import { collapseWhitespace } from "./hebrew.js";

/** Converts a timestamp into a date key in the reader's local timezone. */
export function localDayKey(value) {
  if (value === null || value === undefined || value === "") return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Formats a date key as a readable English calendar label. */
export function dateTitle(key) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key || "")) return "Undated";
  const [year, month, day] = key.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.toLocaleDateString("en-US", {
    month: "long", day: "numeric", year: "numeric",
  });
}

/** Groups cards by their original save date. */
export function groupBySavedDay(cards) {
  const groups = new Map();
  for (const card of cards) {
    const key = localDayKey(card.savedAt) || "undated";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(card);
  }
  return groups;
}

/** Sorts a copy of the saved-word list by timestamp. */
export function sortSavedCards(cards, order = "newest") {
  const result = [...cards];
  result.sort((a, b) => {
    const timeA = Date.parse(a.savedAt || "") || 0;
    const timeB = Date.parse(b.savedAt || "") || 0;
    return order === "oldest" ? timeA - timeB : timeB - timeA;
  });
  return result;
}

/** Formats a timestamp as "Dec 11, 2026, 6:20 PM" in the reader's timezone. */
export function formatDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}

/** The automatic name of a text or note: its first 80 characters on one line. */
export function defaultTitle(text) {
  return collapseWhitespace(text).slice(0, 80);
}

/** Returns the card list with one card replaced by its updated version (e.g. after a review). */
export function mergeReviewedCard(cards, updated) {
  return cards.map((card) => (card.id === updated.id ? { ...card, ...updated } : card));
}

/** "1 word" or "3 words". */
export function wordCount(count) {
  return `${count} ${count === 1 ? "word" : "words"}`;
}

/** "1 page" or "0.4 pages". */
export function pageCount(pages) {
  return `${pages} ${pages === 1 ? "page" : "pages"}`;
}

/** Relative names for recent days ("Today", "Yesterday"), a full date for older ones. */
export function displayDay(key) {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (key === localDayKey(new Date())) return "Today";
  if (key === localDayKey(yesterday)) return "Yesterday";
  return dateTitle(key);
}

/** True when a card has never been reviewed or its review time has come. */
export function isDue(card, now = Date.now()) {
  return !card.nextReviewAt || Date.parse(card.nextReviewAt) <= now;
}

/**
 * The saved words that match a search text and a filter ("all", "due", "learning"),
 * sorted by date ("newest" or "oldest"). The search looks at the word, sentence and translations.
 */
export function filterSavedCards(cards, { search = "", filter = "all", sort = "newest" } = {}, now = Date.now()) {
  const needle = search.trim().toLocaleLowerCase();
  return sortSavedCards(cards.filter((card) => {
    if (filter === "due" && !isDue(card, now)) return false;
    if (filter === "learning" && !["learning", "new"].includes(card.state)) return false;
    if (!needle) return true;
    const corpus = [card.word, card.sentence, ...Object.values(card.translations || {})].join(" ").toLocaleLowerCase();
    return corpus.includes(needle);
  }), sort);
}
