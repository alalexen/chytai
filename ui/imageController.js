import { recognizeHebrewBatch } from "../services/ocrService.js";
import { countChars } from "../utils/stats.js";
import { node } from "./dom.js";

const MAX_IMAGES = 10;

/** Coordinates image selection, cropping and recognition. */
export function createImageController({ elements, state, reader, onScanned }) {
  let ocrRun = 0; // changes when recognition starts or the photos are removed, so a stale run stops
  /** Replaces the preview URL and releases the old one. */
  function setImagePreview(file) {
    if (state.previewUrl) {
      URL.revokeObjectURL(state.previewUrl);
    }

    state.previewUrl = URL.createObjectURL(file);
    elements.imagePreview.src = state.previewUrl;
    elements.imageWorkspace.classList.remove("hidden");
  }

  /** Clears the crop geometry and selection controls. */
  function resetCropSelection() {
    state.cropSelection = null;
    state.cropDragStart = null;
    elements.cropSelection.classList.add("hidden");
    elements.cropSelection.removeAttribute("style");
    elements.applyCropButton.disabled = true;
  }

  /** Enables crop interaction or resets it when disabled. */
  function setCropMode(enabled) {
    state.isCropping = enabled;
    state.cropDragStart = null;
    elements.imagePreviewFrame.classList.toggle("is-cropping", enabled);
    elements.cropControls.classList.toggle("hidden", !enabled);

    if (!enabled) {
      resetCropSelection();
    }
  }

  /** Clamps pointer coordinates to the displayed image. */
  function getCropPoint(event) {
    const rect = elements.imagePreview.getBoundingClientRect();

    return {
      x: Math.min(Math.max(event.clientX - rect.left, 0), rect.width),
      y: Math.min(Math.max(event.clientY - rect.top, 0), rect.height),
      width: rect.width,
      height: rect.height,
    };
  }

  /** Draws a crop rectangle from the drag coordinates. */
  function updateCropSelection(start, current) {
    const left = Math.min(start.x, current.x);
    const top = Math.min(start.y, current.y);
    const width = Math.abs(current.x - start.x);
    const height = Math.abs(current.y - start.y);

    state.cropSelection = { left, top, width, height };

    Object.assign(elements.cropSelection.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${width}px`,
      height: `${height}px`,
    });

    elements.cropSelection.classList.remove("hidden");
    elements.applyCropButton.disabled = width < 12 || height < 12;
  }

  /** Begins a crop on a primary pointer gesture. */
  function startCropDrag(event) {
    if (!state.isCropping || event.button > 0) {
      return;
    }

    event.preventDefault();
    const point = getCropPoint(event);
    state.cropDragStart = point;
    updateCropSelection(point, point);
    elements.imagePreviewFrame.setPointerCapture?.(event.pointerId);
  }

  /** Updates the crop rectangle while dragging. */
  function moveCropDrag(event) {
    if (!state.isCropping || !state.cropDragStart) {
      return;
    }

    event.preventDefault();
    updateCropSelection(state.cropDragStart, getCropPoint(event));
  }

  /** Releases pointer capture when a crop gesture ends. */
  function endCropDrag(event) {
    if (!state.cropDragStart) {
      return;
    }

    moveCropDrag(event);
    state.cropDragStart = null;

    if (elements.imagePreviewFrame.hasPointerCapture?.(event.pointerId)) {
      elements.imagePreviewFrame.releasePointerCapture(event.pointerId);
    }
  }

  /** Restores the original image for OCR. */
  function useFullImage() {
    if (!state.originalImage) {
      return;
    }

    setCropMode(false);
    state.selectedImage = state.originalImage;
    setImagePreview(state.originalImage);
    elements.imageWorkspace.classList.remove("is-cropped");
    elements.recognizeButton.disabled = false;
    elements.ocrStatus.textContent =
      "Full image selected. Ready to recognize Hebrew text.";
  }

  /** Enters manual image crop selection. */
  function enterCropMode() {
    resetCropSelection();
    setCropMode(true);
    elements.ocrStatus.textContent =
      "Crop mode: drag across the image to select the text area.";
  }

  /** Leaves crop mode without changing the source image. */
  function cancelCrop() {
    setCropMode(false);
    elements.ocrStatus.textContent =
      "Crop cancelled. Current image is ready for recognition.";
  }

  /** Lists the chosen photos with their recognition state (only when there are several). */
  function renderQueue(files) {
    elements.imageQueue.classList.toggle("hidden", files.length < 2);
    elements.imageQueue.replaceChildren(...files.map((file, index) => {
      const item = node("li");
      item.append(node("span", "", `${index + 1}. ${file.name}`), node("span", "", "waiting"));
      item.dataset.state = "waiting";
      return item;
    }));
  }

  /** Updates one line of the photo list. */
  function setQueueState(index, itemState) {
    const item = elements.imageQueue.children[index];
    if (!item) return;
    item.dataset.state = itemState;
    item.lastChild.textContent = itemState === "active" ? "reading…" : itemState;
  }

  /** Loads the newly chosen photos: one can be cropped, several are recognized in turn. */
  function handleFileSelection() {
    const chosen = [...elements.imageInput.files];
    const files = chosen.slice(0, MAX_IMAGES);

    if (!files.length) {
      return;
    }

    const isBatch = files.length > 1;
    state.imageBatch = isBatch ? files : [];
    state.originalImage = files[0];
    state.selectedImage = files[0];
    setCropMode(false);
    setImagePreview(files[0]);
    renderQueue(files);
    elements.imageWorkspace.classList.toggle("is-batch", isBatch);
    elements.imageWorkspace.classList.remove("is-cropped");
    elements.recognizeButton.disabled = false;
    const skipped = chosen.length - files.length;
    elements.ocrStatus.textContent = isBatch
      ? `${files.length} photos loaded${skipped ? ` (the first ${MAX_IMAGES} of ${chosen.length})` : ""}. They are recognized one after another into one text.`
      : "Image loaded. Crop it if you only need part of the page.";
  }

  /** Creates a cropped image from display-space coordinates. */
  async function applyImageCrop() {
    const selection = state.cropSelection;

    if (!selection || !state.selectedImage) {
      return;
    }

    elements.applyCropButton.disabled = true;

    try {
      const bitmap = await createImageBitmap(state.selectedImage);
      const displayedWidth = elements.imagePreview.clientWidth;
      const displayedHeight = elements.imagePreview.clientHeight;
      const scaleX = bitmap.width / displayedWidth;
      const scaleY = bitmap.height / displayedHeight;

      const sourceX = Math.max(0, Math.round(selection.left * scaleX));
      const sourceY = Math.max(0, Math.round(selection.top * scaleY));
      const sourceWidth = Math.min(
        bitmap.width - sourceX,
        Math.max(1, Math.round(selection.width * scaleX)),
      );
      const sourceHeight = Math.min(
        bitmap.height - sourceY,
        Math.max(1, Math.round(selection.height * scaleY)),
      );

      const canvas = document.createElement("canvas");
      canvas.width = sourceWidth;
      canvas.height = sourceHeight;

      const context = canvas.getContext("2d");
      context.drawImage(
        bitmap,
        sourceX,
        sourceY,
        sourceWidth,
        sourceHeight,
        0,
        0,
        sourceWidth,
        sourceHeight,
      );
      bitmap.close();

      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob(
          (result) => {
            if (result) {
              resolve(result);
            } else {
              reject(new Error("Could not create cropped image."));
            }
          },
          "image/png",
        );
      });

      const croppedFile = new File([blob], "cropped-hebrew-page.png", {
        type: "image/png",
      });

      state.selectedImage = croppedFile;
      setCropMode(false);
      setImagePreview(croppedFile);
      // "Undo crop" is only offered once a crop has been applied.
      elements.imageWorkspace.classList.add("is-cropped");
      elements.recognizeButton.disabled = false;
      elements.ocrStatus.textContent =
        "Crop applied. Ready to recognize Hebrew text.";
    } catch (error) {
      console.error("Could not crop image:", error);
      elements.ocrStatus.textContent =
        "Could not crop this image. You can use the full image instead.";
      elements.applyCropButton.disabled = false;
    }
  }

  /** Recognizes the selected photo(s) and writes the joined text to the editor. */
  async function runOcr() {
    if (!state.selectedImage) {
      return;
    }

    const images = state.imageBatch.length ? state.imageBatch : [state.selectedImage];
    const isBatch = images.length > 1;
    let current = 0;
    const run = ++ocrRun;
    elements.recognizeButton.disabled = true;
    elements.ocrProgress.value = 0;
    elements.ocrProgress.classList.remove("hidden");

    try {
      const results = await recognizeHebrewBatch(images, state.settings.ocrEngine, {
        isCancelled: () => run !== ocrRun,
        onProgress(status, progress) {
          if (run !== ocrRun) return;
          const percentage =
            typeof progress === "number"
              ? ` ${Math.round(progress * 100)}%`
              : "";

          if (typeof progress === "number") {
            // One bar for the whole batch: finished photos plus the share of the current one.
            elements.ocrProgress.value = (current + progress) / images.length;
          }

          elements.ocrStatus.textContent =
            `${isBatch ? `Photo ${current + 1} of ${images.length}: ` : ""}${status || "Processing"}${percentage}`;
        },
        onImageStart(index) {
          current = index;
          if (isBatch) {
            setImagePreview(images[index]);
            setQueueState(index, "active");
          }
        },
        onImageDone(index, result) {
          if (isBatch) setQueueState(index, result.failed ? "failed" : "done");
        },
      });

      if (run !== ocrRun) return; // the photos were removed meanwhile

      // One line break between photos: a sentence may continue on the next page.
      const text = results.map((result) => result.text).filter(Boolean).join("\n");
      const failed = results.filter((result) => result.failed).length;
      if (!text) throw new Error("No text was recognized.");

      onScanned(countChars(text));
      elements.editableText.value = text;
      reader.setReaderMode("edit");
      reader.updateTextWorkspaceControls();
      const usedGoogle = results.every((result) => result.failed || result.provider === "google-vision");
      elements.ocrStatus.textContent =
        `${isBatch ? `${images.length - failed} of ${images.length} photos recognized` : "Recognized"} with ${usedGoogle ? "Google Vision" : "local Tesseract"}` +
        (failed ? `. ${failed} failed — try sharper photos for those.` : "");
    } catch (error) {
      console.error("Hebrew OCR failed:", error);
      if (run !== ocrRun) return;
      elements.ocrStatus.textContent =
        "OCR failed. Try a sharper photo with the page filling most of the frame.";
    } finally {
      if (run === ocrRun) {
        elements.recognizeButton.disabled = false;
        elements.ocrProgress.classList.add("hidden");
      }
    }
  }

  /** Releases image resources and resets temporary OCR state. */
  function clear() {
    ocrRun += 1;
    if (state.previewUrl) {
      URL.revokeObjectURL(state.previewUrl);
      state.previewUrl = "";
    }

    state.selectedImage = null;
    state.imageBatch = [];
    state.originalImage = null;
    state.cropSelection = null;
    state.isCropping = false;
    state.cropDragStart = null;

    elements.imageInput.value = "";
    elements.imagePreview.removeAttribute("src");
    elements.imageWorkspace.classList.add("hidden");
    elements.imageWorkspace.classList.remove("is-batch");
    elements.imageQueue.replaceChildren();
    elements.imageQueue.classList.add("hidden");
    elements.imagePreviewFrame.classList.remove("is-cropping");
    elements.cropControls.classList.add("hidden");
    resetCropSelection();
    elements.recognizeButton.disabled = true;
    elements.ocrStatus.textContent = "";
    elements.ocrProgress.value = 0;
    elements.ocrProgress.classList.add("hidden");
  }

  return {
    applyImageCrop,
    cancelCrop,
    clear,
    endCropDrag,
    enterCropMode,
    handleFileSelection,
    moveCropDrag,
    resetCropSelection,
    runOcr,
    startCropDrag,
    useFullImage,
  };
}
