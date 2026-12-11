export const LANGUAGE_NAMES = { en: "English", ru: "Russian", uk: "Ukrainian" };

/** Longest translation a user may type for one word. */
export const MAX_TRANSLATION_LENGTH = 200;

/** Languages enabled in Settings, in the user's order. */
export function enabledLanguages(settings) {
  return settings.translationLanguages.filter((code) => LANGUAGE_NAMES[code]);
}

/** Picks the enabled languages from stored translations, or null if any is missing. */
export function pickTranslations(stored, settings) {
  const languages = enabledLanguages(settings);
  if (!stored || !languages.every((code) => stored[code])) return null;
  return Object.fromEntries(languages.map((code) => [code, stored[code]]));
}
