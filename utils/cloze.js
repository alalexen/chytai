import { stripHebrewMarks } from "./hebrew.js";

const HEBREW_MARKS = "[\\u0591-\\u05C7]*";
const HEBREW_RANGE = "\\u0590-\\u05FF";

/**
 * Finds a saved word inside its sentence and returns the text before and after it,
 * or null when the word is not there as a whole word (marks may differ).
 */
export function buildCloze(card) {
  const letters = [...stripHebrewMarks(card.word || "")];
  if (!letters.length || !card.sentence) return null;
  const word = letters.map((letter) => letter.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(HEBREW_MARKS);
  const pattern = new RegExp(`(?<![${HEBREW_RANGE}])${HEBREW_MARKS}${word}${HEBREW_MARKS}(?![${HEBREW_RANGE}])`, "u");
  const match = pattern.exec(card.sentence);
  if (!match) return null;
  return {
    before: card.sentence.slice(0, match.index),
    answer: match[0],
    after: card.sentence.slice(match.index + match[0].length),
  };
}

/** Fisher-Yates shuffle of a copy. */
export function shuffle(items, random = Math.random) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

/** True when a card has never been reviewed or its review time has come. */
export function isDue(card, now = Date.now()) {
  return !card.nextReviewAt || Date.parse(card.nextReviewAt) <= now;
}

/** Cards that can be played as a fill-the-blank question, each with its blanked sentence. */
export function clozeCandidates(cards) {
  return cards.flatMap((card) => {
    const cloze = buildCloze(card);
    return cloze ? [{ card, cloze }] : [];
  });
}

/**
 * Builds one round: due words first, then the others, each with the correct word
 * and up to three other saved words as options. Needs at least two different words.
 */
export function buildRound(cards, { size = 10, random = Math.random, now = Date.now() } = {}) {
  const candidates = clozeCandidates(cards);
  const ordered = [
    ...shuffle(candidates.filter(({ card }) => isDue(card, now)), random),
    ...shuffle(candidates.filter(({ card }) => !isDue(card, now)), random),
  ].slice(0, size);
  // One entry per distinct word (marks ignored); built once for all questions.
  const distinctWords = [...new Map(cards.map((card) => [stripHebrewMarks(card.word), card.word]))];
  return ordered.flatMap(({ card, cloze }) => {
    const answerKey = stripHebrewMarks(card.word);
    const others = distinctWords.filter(([key]) => key !== answerKey).map(([, word]) => word);
    if (!others.length) return [];
    const options = shuffle([card.word, ...shuffle(others, random).slice(0, 3)], random);
    return [{ card, cloze, options }];
  });
}
