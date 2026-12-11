import { readJson, safeSetItem } from "../utils/storage.js";
import { requestJson as request } from "./apiClient.js";

const STORAGE_KEY = "hebrewReaderFlashcards";
const MIGRATED_KEY = "hebrewReaderFlashcardsImportedToPostgresV1";

/** Reads old localStorage cards, keeping them as a backup; corrupt data counts as no cards. */
function loadLegacyFlashcards() {
  const cards = readJson(localStorage, STORAGE_KEY, []);
  if (!Array.isArray(cards)) return [];
  return cards.map(({ example, ...card }) => card);
}

/** Imports legacy words once (retrying until it succeeds) before reading database-backed cards. */
export async function initializeFlashcards() {
  if (localStorage.getItem(MIGRATED_KEY) !== "true") {
    const legacy = loadLegacyFlashcards();
    // One server transaction; the acknowledgement is written only after success.
    await request("/api/flashcards/import", {
      method: "POST",
      body: JSON.stringify({ cards: legacy }),
    });
    safeSetItem(localStorage, MIGRATED_KEY, "true");
  }
  return request("/api/flashcards");
}

/** Stores or updates one card through the PostgreSQL API. */
export async function saveFlashcard(card) {
  return request("/api/flashcards", {
    method: "POST",
    body: JSON.stringify(card),
  });
}

/** Deletes a card then fetches the updated collection. */
export async function removeFlashcard(id) {
  await request(`/api/flashcards/${encodeURIComponent(id)}`, { method: "DELETE" });
  return request("/api/flashcards");
}

