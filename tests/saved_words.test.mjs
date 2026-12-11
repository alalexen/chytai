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
