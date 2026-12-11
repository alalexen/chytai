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

/** Deletes cards, then fetches the updated collection; `failed` counts the ones that could not be deleted. */
export async function removeFlashcards(ids) {
  const results = await Promise.allSettled(
    ids.map((id) => request(`/api/flashcards/${encodeURIComponent(id)}`, { method: "DELETE" })),
  );
  const cards = await request("/api/flashcards");
  return { cards, failed: results.filter((result) => result.status === "rejected").length };
}

/** Deletes one card and returns the updated collection. */
export async function removeFlashcard(id) {
  const { cards, failed } = await removeFlashcards([id]);
  if (failed) throw new Error("Could not delete the card.");
  return cards;
}

