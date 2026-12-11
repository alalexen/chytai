import assert from "node:assert/strict";
import test from "node:test";

import { splitIntoSentences } from "../utils/hebrew.js";

test("line breaks inside a sentence do not split it", () => {
  const sentences = splitIntoSentences("אני הולך\nלמקום חדש.\nהיום יום\nיפה.");
  assert.deepEqual(sentences.map((s) => s.trim()), ["אני הולך למקום חדש.", "היום יום יפה."]);
});

test("blank lines keep paragraphs apart", () => {
  const sentences = splitIntoSentences("שלום עולם.\n\nמה שלומך?");
  assert.deepEqual(sentences.map((s) => s.trim()), ["שלום עולם.", "", "מה שלומך?"]);
});

test("windows line endings are handled like unix ones", () => {
  const sentences = splitIntoSentences("אני הולך\r\nלבית הספר.");
  assert.deepEqual(sentences.map((s) => s.trim()), ["אני הולך לבית הספר."]);
});

test("a decimal point does not end a sentence", () => {
  const sentences = splitIntoSentences("המחיר 3.5 שקלים. זה זול.");
  assert.deepEqual(sentences.map((s) => s.trim()), ["המחיר 3.5 שקלים.", "זה זול."]);
});

test("repeated punctuation stays with its sentence", () => {
  const sentences = splitIntoSentences("מה?! כן... בסדר.");
  assert.deepEqual(sentences.map((s) => s.trim()), ["מה?!", "כן...", "בסדר."]);
});

test("a line with only spaces is a paragraph break", () => {
  const sentences = splitIntoSentences("שורה אחת.\n \nשורה שתיים.");
  assert.deepEqual(sentences.map((s) => s.trim()).filter(Boolean), ["שורה אחת.", "שורה שתיים."]);
  assert.ok(sentences.some((s) => s.includes("\n")), "the paragraph break is kept");
});

test("text without punctuation is one sentence", () => {
  assert.deepEqual(splitIntoSentences("אין כאן נקודה"), ["אין כאן נקודה"]);
});
