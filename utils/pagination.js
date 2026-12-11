import { countWords, WORDS_PER_PAGE } from "./stats.js";

/**
 * Groups sentences into reading pages of about `wordsPerPage` words. A sentence is never
 * split, so a page ends at the first sentence boundary at or after the limit.
 * Returns the index of the first sentence of every page (always at least [0]).
 */
export function paginateSentences(sentences, wordsPerPage = WORDS_PER_PAGE) {
  const starts = [0];
  let words = 0;
  sentences.forEach((sentence, index) => {
    if (words >= wordsPerPage) {
      starts.push(index);
      words = 0;
    }
    words += countWords(sentence);
  });
  return starts;
}

/** The page that contains a sentence, given the page start indexes. */
export function pageOfSentence(starts, sentenceIndex) {
  let page = 0;
  while (page + 1 < starts.length && starts[page + 1] <= sentenceIndex) page += 1;
  return page;
}
