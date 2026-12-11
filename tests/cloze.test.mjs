import test from "node:test";
import assert from "node:assert/strict";
import { buildCloze, buildRound } from "../utils/cloze.js";
import { isDue } from "../utils/savedWords.js";

const card = (id, word, sentence, nextReviewAt = null) => ({ id, word, sentence, nextReviewAt, translations: {} });

test("blanks a whole word in its sentence", () => {
  const cloze = buildCloze(card(1, "ספר", "אני קורא ספר טוב."));
  assert.deepEqual(cloze, { before: "אני קורא ", answer: "ספר", after: " טוב." });
});

test("matches a word whose vowel marks differ from the sentence", () => {
  const cloze = buildCloze(card(1, "ספר", "אני קורא סֵפֶר טוב."));
  assert.equal(cloze.answer, "סֵפֶר");
});

test("does not blank part of a longer word or a missing word", () => {
  assert.equal(buildCloze(card(1, "ספר", "הספרים נמצאים כאן")), null);
  assert.equal(buildCloze(card(1, "בית", "אני קורא ספר")), null);
  assert.equal(buildCloze(card(1, "בית", "")), null);
});

test("a round has the right word among distinct options", () => {
  const cards = [
    card(1, "ספר", "אני קורא ספר טוב."),
    card(2, "בית", "זה הבית שלי"),
    card(3, "בית", "בית גדול"),
    card(4, "חתול", "החתול ישן"),
  ];
  const round = buildRound(cards, { random: () => 0.3 });
  assert.ok(round.length >= 1);
  for (const question of round) {
    assert.ok(question.options.includes(question.card.word));
    assert.equal(new Set(question.options).size, question.options.length);
    assert.ok(question.options.length >= 2 && question.options.length <= 4);
  }
});

test("a single saved word cannot make a round", () => {
  assert.deepEqual(buildRound([card(1, "ספר", "אני קורא ספר")]), []);
});

test("due words come first", () => {
  const now = Date.parse("2026-12-11T12:00:00Z");
  const cards = [
    card(1, "ספר", "אני קורא ספר", "2026-12-20T00:00:00Z"),
    card(2, "בית", "בית גדול", "2026-12-01T00:00:00Z"),
    card(3, "חתול", "חתול ישן"),
  ];
  assert.equal(isDue(cards[0], now), false);
  const round = buildRound(cards, { now });
  assert.equal(round.at(-1).card.id, 1);
});
