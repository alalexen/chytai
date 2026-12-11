import test from "node:test";
import assert from "node:assert/strict";
import { dateTitle, groupBySavedDay, localDayKey, sortSavedCards } from "../utils/savedWords.js";

test("local calendar keys are stable and empty dates stay undated", () => {
  assert.equal(localDayKey(new Date(2026, 9, 10, 20, 30)), "2026-10-10");
  assert.equal(localDayKey(null), null);
  assert.equal(localDayKey(""), null);
  assert.equal(localDayKey("not-a-date"), null);
});

test("words are grouped by their saved date, not by review time", () => {
  const cards = [
    // Local times at noon: the same calendar day in every time zone.
    { id: 1, savedAt: new Date(2026, 9, 10, 12, 0).toISOString(), nextReviewAt: "2026-10-15T10:00:00.000Z" },
    { id: 2, savedAt: new Date(2026, 9, 10, 12, 30).toISOString(), nextReviewAt: "2026-11-11T10:00:00.000Z" },
    { id: 3, savedAt: null },
  ];
  const groups = groupBySavedDay(cards);
  assert.equal(groups.get(localDayKey(cards[0].savedAt)).length, 2);
  assert.equal(groups.get("undated").length, 1);
});

test("date sorting keeps the source immutable", () => {
  const cards = [
    { id: 1, savedAt: "2026-10-09T10:00:00Z" },
    { id: 2, savedAt: "2026-10-10T10:00:00Z" },
    { id: 3, savedAt: "2026-10-08T10:00:00Z" },
  ];
  assert.deepEqual(sortSavedCards(cards).map((card) => card.id), [2, 1, 3]);
  assert.deepEqual(sortSavedCards(cards, "oldest").map((card) => card.id), [3, 1, 2]);
  assert.deepEqual(cards.map((card) => card.id), [1, 2, 3]);
});

test("calendar day titles are readable", () => {
  assert.equal(dateTitle("2026-10-10"), "October 10, 2026");
  assert.equal(dateTitle("undated"), "Undated");
});

test("titles and dates for texts and notes", async () => {
  const { defaultTitle, formatDateTime } = await import("../utils/savedWords.js");
  assert.equal(defaultTitle("  שלום\n\n  עולם  "), "שלום עולם");
  assert.equal(defaultTitle("מילה ".repeat(100)).length, 80);
  assert.equal(formatDateTime("not a date"), "");
  assert.match(formatDateTime(new Date(2026, 11, 11, 18, 20).toISOString()), /^Dec 11, 2026, 6:20\s?PM$/);
});

test("a reviewed card replaces only its own entry", async () => {
  const { mergeReviewedCard } = await import("../utils/savedWords.js");
  const cards = [{ id: 1, word: "ספר", state: "new" }, { id: 2, word: "בית", state: "new" }];
  const merged = mergeReviewedCard(cards, { id: 2, state: "review", nextReviewAt: "2026-12-12T00:00:00Z" });
  assert.deepEqual(merged[0], cards[0]);
  assert.deepEqual(merged[1], { id: 2, word: "בית", state: "review", nextReviewAt: "2026-12-12T00:00:00Z" });
  assert.equal(cards[1].state, "new", "the original list is not changed");
});

test("counts are written with the right plural", async () => {
  const { pageCount, wordCount } = await import("../utils/savedWords.js");
  assert.equal(wordCount(1), "1 word");
  assert.equal(wordCount(0), "0 words");
  assert.equal(pageCount(1), "1 page");
  assert.equal(pageCount(0.4), "0.4 pages");
});

test("recent days get relative names, older ones a date", async () => {
  const { displayDay, localDayKey } = await import("../utils/savedWords.js");
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  assert.equal(displayDay(localDayKey(new Date())), "Today");
  assert.equal(displayDay(localDayKey(yesterday)), "Yesterday");
  assert.equal(displayDay("2020-03-04"), "March 4, 2020");
});

test("a word is due when it was never reviewed or its time has come", async () => {
  const { isDue } = await import("../utils/savedWords.js");
  const now = Date.parse("2026-12-11T12:00:00Z");
  assert.equal(isDue({ nextReviewAt: null }, now), true);
  assert.equal(isDue({ nextReviewAt: "2026-12-11T11:00:00Z" }, now), true);
  assert.equal(isDue({ nextReviewAt: "2026-12-12T00:00:00Z" }, now), false);
});

test("saved words are searched, filtered and sorted", async () => {
  const { filterSavedCards } = await import("../utils/savedWords.js");
  const now = Date.parse("2026-12-11T12:00:00Z");
  const cards = [
    { id: 1, word: "ספר", sentence: "אני קורא", translations: { en: "Book" }, state: "review", savedAt: "2026-12-01T10:00:00Z", nextReviewAt: "2026-12-20T00:00:00Z" },
    { id: 2, word: "בית", sentence: "", translations: { en: "house" }, state: "new", savedAt: "2026-12-05T10:00:00Z", nextReviewAt: null },
    { id: 3, word: "חתול", sentence: "", translations: { en: "cat" }, state: "learning", savedAt: "2026-12-03T10:00:00Z", nextReviewAt: "2026-12-10T00:00:00Z" },
  ];
  const ids = (options) => filterSavedCards(cards, options, now).map((card) => card.id);
  assert.deepEqual(ids({}), [2, 3, 1]);
  assert.deepEqual(ids({ sort: "oldest" }), [1, 3, 2]);
  assert.deepEqual(ids({ filter: "due" }), [2, 3]);
  assert.deepEqual(ids({ filter: "learning" }), [2, 3]);
  assert.deepEqual(ids({ search: "BOOK" }), [1], "case-insensitive, looks at translations");
  assert.deepEqual(ids({ search: "אני" }), [1], "looks at the sentence");
  assert.deepEqual(ids({ search: "nothing" }), []);
  assert.equal(cards.length, 3, "the source list is not changed");
});
