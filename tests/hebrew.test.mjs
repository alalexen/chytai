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
