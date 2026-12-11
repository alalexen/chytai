/**
 * Returns true when the token contains at least one Hebrew character.
 */
/** Returns whether the input contains at least one Hebrew character. */
export function containsHebrew(token) {
  return /[\u0590-\u05FF]/u.test(token);
}

/**
 * Removes surrounding punctuation while preserving Hebrew letters and marks.
 */
/** Normalizes selected tokens for saving and translating. */
export function normalizeHebrewWord(token) {
  return token.replace(/^[^\u0590-\u05FF]+|[^\u0590-\u05FF]+$/gu, "");
}

/**
 * Removes Hebrew vowel and cantillation marks for dictionary lookups.
 */
/** Removes Hebrew marks from a word when needed. */
export function stripHebrewMarks(text) {
  return text.normalize("NFD").replace(/[\u0591-\u05C7]/gu, "").normalize("NFC");
}

/**
 * Splits text into sentence-like chunks while preserving punctuation.
 */
/**
 * Splits a Hebrew passage into sentences while preserving context.
 * A single line break comes from page layout (OCR, PDF, narrow columns), not from
 * the author, so it is joined: speech must not pause at the end of a printed line.
 * Blank lines still separate paragraphs.
 */
export function splitIntoSentences(text) {
  const flowed = text.replace(/\r\n/g, "\n").replace(/([^\n])[ \t]*\n(?!\n)/g, "$1 ");
  return flowed.match(/[^.!?…\n]+[.!?…]?|\n+/gu) || [flowed];
}
