import test from "node:test";
import assert from "node:assert/strict";
import { pageOfSentence, paginateSentences } from "../utils/pagination.js";

const sentence = (words) => Array(words).fill("מילה").join(" ") + ".";

test("a short text is one page", () => {
  assert.deepEqual(paginateSentences([sentence(10), sentence(20)], 250), [0]);
  assert.deepEqual(paginateSentences([], 250), [0]);
});

test("pages end at sentence boundaries once the word limit is reached", () => {
  const sentences = [sentence(100), sentence(100), sentence(100), sentence(100), sentence(100)];
  assert.deepEqual(paginateSentences(sentences, 250), [0, 3]);
});

test("one very long sentence stays whole on its own page", () => {
  assert.deepEqual(paginateSentences([sentence(600), sentence(5)], 250), [0, 1]);
});

test("finds the page of a sentence", () => {
  const starts = [0, 3, 7];
  assert.equal(pageOfSentence(starts, 0), 0);
  assert.equal(pageOfSentence(starts, 2), 0);
  assert.equal(pageOfSentence(starts, 3), 1);
  assert.equal(pageOfSentence(starts, 9), 2);
});
