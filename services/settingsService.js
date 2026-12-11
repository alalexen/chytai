import { safeSetItem } from "../utils/storage.js";
const STORAGE_KEY = "hebrewReaderSettings";
const LEGACY_VOICE_STORAGE_KEY = "hebrewReaderVoiceURI";

const SUPPORTED_TRANSLATION_LANGUAGES = ["uk", "en", "ru"];

const DEFAULT_SETTINGS = Object.freeze({
  translationProvider: "google-nmt",
  ocrEngine: "tesseract",
  translationLanguages: [...SUPPORTED_TRANSLATION_LANGUAGES],
  voiceURI: "",
  theme: "light",
});

/** Keep only supported languages while preserving their selected order. */
/** Keeps valid translation languages in stable order. */
function normalizeLanguages(value) {
  if (!Array.isArray(value)) {
    return [...DEFAULT_SETTINGS.translationLanguages];
  }

  const uniqueLanguages = [
    ...new Set(value.filter((code) => SUPPORTED_TRANSLATION_LANGUAGES.includes(code))),
  ];

  return uniqueLanguages.length
    ? uniqueLanguages.slice(0, 3)
    : [...DEFAULT_SETTINGS.translationLanguages];
}

/** Loads validated user preferences with backwards-compatible defaults. */
export function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");

    return {
      translationProvider:
        saved.translationProvider === "mymemory" ? "mymemory" : "google-nmt",
      ocrEngine:
        saved.ocrEngine === "google-vision" ? "google-vision" : "tesseract",
      translationLanguages: normalizeLanguages(saved.translationLanguages),
      theme: saved.theme === "dark" ? "dark" : "light",
      voiceURI:
        typeof saved.voiceURI === "string"
          ? saved.voiceURI
          : localStorage.getItem(LEGACY_VOICE_STORAGE_KEY) || "",
    };
  } catch (error) {
    console.warn("Could not load saved settings:", error);
    return {
      ...DEFAULT_SETTINGS,
      translationLanguages: [...DEFAULT_SETTINGS.translationLanguages],
      voiceURI: DEFAULT_SETTINGS.voiceURI,
    };
  }
}

/** Persists current preferences and cleans obsolete voice storage. */
export function saveSettings(settings) {
  if (safeSetItem(localStorage, STORAGE_KEY, JSON.stringify(settings))) {
    localStorage.removeItem(LEGACY_VOICE_STORAGE_KEY);
  }
}
