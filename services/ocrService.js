import { preprocessImageForOcr } from "./imageProcessingService.js";

/** Submits an image to the configured Google Vision backend. */
async function recognizeWithGoogleVision(image, onProgress) {
  onProgress("Trying Google Vision OCR", 0.1);

  const response = await fetch("/api/ocr", {
    method: "POST",
    headers: {
      "Content-Type": image.type || "application/octet-stream",
    },
    body: image,
  });

  if (!response.ok) {
    throw new Error("Google Vision OCR is unavailable.");
  }

  const payload = await response.json();
  return (payload.text || "").trim();
}

/** Starts a local Hebrew OCR worker that reports progress. */
async function createTesseractWorker(onProgress) {
  if (!window.Tesseract) {
    throw new Error("Tesseract.js is not available.");
  }

  const worker = await window.Tesseract.createWorker("heb", 1, {
    logger(message) {
      onProgress(message.status, message.progress);
    },
  });
  await worker.setParameters({
    tessedit_pageseg_mode: "6",
    preserve_interword_spaces: "1",
  });
  return worker;
}

/** Recognizes one image with an existing local worker. */
async function recognizeWithTesseract(worker, image, onProgress) {
  onProgress("Preparing image for local OCR", 0);
  const result = await worker.recognize(await preprocessImageForOcr(image));
  return result.data.text.trim();
}

/** Reads one image: Google Vision if selected, falling back to local Tesseract.js. */
async function recognizeOne(image, provider, onProgress, getWorker) {
  if (provider === "google-vision") {
    try {
      const text = await recognizeWithGoogleVision(image, onProgress);
      if (text) {
        onProgress("Google Vision OCR complete", 1);
        return { text, provider: "google-vision" };
      }
      throw new Error("Google Vision returned no text.");
    } catch (error) {
      console.warn("Google Vision OCR failed, using Tesseract.js:", error);
      onProgress("Google Vision unavailable. Using local OCR", 0);
    }
  }
  return { text: await recognizeWithTesseract(await getWorker(), image, onProgress), provider: "tesseract" };
}

/**
 * Recognizes images one after another and returns one result per image:
 * { text, provider } or { text: "", failed: true }. One failed image does not stop the others.
 * The local worker is started once and shared by all images. Stops early when `isCancelled()` is true.
 */
export async function recognizeHebrewBatch(
  images,
  provider = "tesseract",
  { onProgress = () => {}, onImageStart = () => {}, onImageDone = () => {}, isCancelled = () => false } = {},
) {
  let worker = null;
  const getWorker = async () => {
    worker ??= await createTesseractWorker(onProgress);
    return worker;
  };
  const results = [];
  try {
    for (const [index, image] of images.entries()) {
      if (isCancelled()) break;
      onImageStart(index);
      let result;
      try {
        result = await recognizeOne(image, provider, onProgress, getWorker);
      } catch (error) {
        console.error(`OCR failed for image ${index + 1}:`, error);
        result = { text: "", failed: true };
      }
      results.push(result);
      onImageDone(index, result);
    }
  } finally {
    await worker?.terminate();
  }
  return results;
}
