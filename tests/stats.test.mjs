import test from "node:test";
import assert from "node:assert/strict";
import { METRICS, countWords, dayParts, formatDuration, metricTotal, pagesFromWords } from "../utils/stats.js";

const day = { read_seconds: 600, study_seconds: 120, trainer_seconds: 0, words_read: 500, reviews: 7, new_words: 2 };

test("counts words and converts them to pages of 250 words", () => {
  assert.equal(countWords("שלום עולם\n  מה שלומך?"), 4);
  assert.equal(countWords("   "), 0);
  assert.equal(pagesFromWords(500), 2);
  assert.equal(pagesFromWords(100), 0.4);
});

test("formats durations", () => {
  assert.equal(formatDuration(45), "45 s");
  assert.equal(formatDuration(720), "12 min");
  assert.equal(formatDuration(3900), "1 h 05 min");
});

test("splits a day into the stacked parts of each metric", () => {
  assert.deepEqual(dayParts(day, "time").map((part) => part.value), [600, 120, 0]);
  assert.deepEqual(dayParts(day, "pages").map((part) => part.value), [2]);
  assert.deepEqual(dayParts(day, "reviews").map((part) => part.value), [7]);
});

test("totals a metric over several days", () => {
  assert.equal(metricTotal([day, day], "time"), 1440);
  assert.equal(metricTotal([day, day], "pages"), 4);
  assert.equal(metricTotal([], "words"), 0);
  for (const metric of Object.values(METRICS)) assert.ok(metric.parts.length > 0 && metric.format(1));
});

test("counts characters without whitespace", async () => {
  const { countChars } = await import("../utils/stats.js");
  assert.equal(countChars("שלום עולם\n"), 8);
  assert.equal(countChars("  \n "), 0);
});

test("the characters metric stacks read and scanned characters", () => {
  const sample = { chars_read: 1200, chars_scanned: 300 };
  assert.deepEqual(dayParts(sample, "chars").map((part) => part.value), [1200, 300]);
  assert.equal(metricTotal([sample, sample], "chars"), 3000);
  assert.equal(METRICS.chars.format(1500), "1,500 characters");
});
