import { containsHebrew } from "../utils/hebrew.js";
import { readJson, safeSetItem } from "../utils/storage.js";

const CACHE_STORAGE_KEY = "hebrewReaderTranslationCache";
const CACHE_LIMIT = 3000;
const TRANSLATION_ENDPOINT = "https://api.mymemory.translated.net/get";

/**
 * Translations survive reloads in localStorage, so a word translated once is
 * served locally afterwards. The oldest entries are dropped past CACHE_LIMIT.
 */
const translationCache = (() => {
  const stored = readJson(localStorage, CACHE_STORAGE_KEY, []);
  // Keep only well-formed [key, text] pairs; anything else is ignored.
  const entries = new Map(
    Array.isArray(stored)
      ? stored.filter((pair) => Array.isArray(pair) && typeof pair[0] === "string" && typeof pair[1] === "string")
      : [],
  );

  let persistTimer = null;

  function flushNow() {
    if (persistTimer === null) return;
    clearTimeout(persistTimer);
    persistTimer = null;
    while (entries.size > CACHE_LIMIT) entries.delete(entries.keys().next().value);
    safeSetItem(localStorage, CACHE_STORAGE_KEY, JSON.stringify([...entries]));
  }

  // One write per burst of translations instead of one per language.
  function schedulePersist() {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      while (entries.size > CACHE_LIMIT) entries.delete(entries.keys().next().value);
      // If storage is full the in-memory cache still works for this session.
      safeSetItem(localStorage, CACHE_STORAGE_KEY, JSON.stringify([...entries]));
    }, 500);
  }

  // Write pending changes before the tab goes away.
  window.addEventListener("pagehide", flushNow);

  return {
    has: (key) => entries.has(key),
    get: (key) => entries.get(key),
    set(key, value) {
      entries.delete(key); // re-insert so recently used entries are evicted last
      entries.set(key, value);
      schedulePersist();
    },
  };
})();

/** Requests one translation from the MyMemory provider. */
async function requestMyMemoryTranslation(text, sourceLanguage, targetLanguage, refresh) {
  const cacheKey = `mymemory:${sourceLanguage}:${targetLanguage}:${text}`;

  if (!refresh && translationCache.has(cacheKey)) {
    return translationCache.get(cacheKey);
  }

  const byteLength = new TextEncoder().encode(text).length;

  if (byteLength > 500) {
    throw new Error("The selected text is too long for the free translation request.");
  }

  const url = new URL(TRANSLATION_ENDPOINT);
  url.searchParams.set("q", text);
  url.searchParams.set("langpair", `${sourceLanguage}|${targetLanguage}`);

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Translation request failed with status ${response.status}.`);
  }

  const data = await response.json();
  const translatedText = data?.responseData?.translatedText?.trim();

  // MyMemory reports quota and other errors as HTTP 200 with a warning text; never cache those.
  if (!translatedText || Number(data?.responseStatus) !== 200) {
    throw new Error("The translation service returned no usable result.");
  }

  translationCache.set(cacheKey, translatedText);
  return translatedText;
}

/** Translates selected text through MyMemory. */
async function translateWithMyMemory(text, targetLanguage, refresh) {
  const cleanText = text.trim();

  if (!cleanText) {
    return "";
  }

  if (targetLanguage === "en") {
    return requestMyMemoryTranslation(cleanText, "he", "en", refresh);
  }

  try {
    const directTranslation = await requestMyMemoryTranslation(
      cleanText,
      "he",
      targetLanguage,
      refresh,
    );

    if (!containsHebrew(directTranslation)) {
      return directTranslation;
    }
  } catch (error) {
    console.warn("Direct translation failed, trying English fallback:", error);
  }

  const englishTranslation = await requestMyMemoryTranslation(cleanText, "he", "en", refresh);
  return requestMyMemoryTranslation(englishTranslation, "en", targetLanguage, refresh);
}

/** Requests translation via the configured Google provider. */
async function translateWithGoogle(text, targetLanguage, refresh) {
  const cacheKey = `google-nmt:he:${targetLanguage}:${text}`;

  if (!refresh && translationCache.has(cacheKey)) {
    return translationCache.get(cacheKey);
  }

  const response = await fetch("/api/translate", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      text,
      target: targetLanguage,
    }),
  });

  if (!response.ok) {
    let detail = "Google Translation is unavailable.";

    try {
      const body = await response.json();
      detail = body.error || detail;
    } catch {
      // Keep the generic error.
    }

    throw new Error(detail);
  }

  const data = await response.json();
  const translatedText = data?.text?.trim();

  if (!translatedText) {
    throw new Error("Google Translation returned an empty result.");
  }

  translationCache.set(cacheKey, translatedText);
  return translatedText;
}

/**
 * Translates Hebrew into multiple target languages.
 * Google NMT falls back to MyMemory when the local Google backend is unavailable.
 */
/** Collects translations in the enabled interface languages. */
export async function translateIntoLanguages(
  text,
  targetLanguages,
  provider = "google-nmt",
  { refresh = false } = {},
) {
  // refresh skips cached results and stores fresh ones (used by "Retry translation").
  const cleanText = text.trim();

  const translateOne = async (languageCode) => {
    if (provider === "mymemory") {
      return translateWithMyMemory(cleanText, languageCode, refresh);
    }
    try {
      return await translateWithGoogle(cleanText, languageCode, refresh);
    } catch (error) {
      console.warn("Google Translation failed, using MyMemory:", error);
      return translateWithMyMemory(cleanText, languageCode, refresh);
    }
  };

  // One failing language must not discard the others; only a total failure throws.
  const results = await Promise.allSettled(targetLanguages.map(translateOne));
  const entries = results.flatMap((result, index) =>
    result.status === "fulfilled" ? [[targetLanguages[index], result.value]] : [],
  );
  if (!entries.length && results.length) throw results[0].reason;

  return Object.fromEntries(entries);
}
