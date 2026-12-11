import { readJson, safeSetItem } from "../utils/storage.js";
import { requestJson as request } from "./apiClient.js";

const SESSION_KEY = "hebrewReaderSessionTexts";
const SESSION_LIMIT = 20;

/** Lists texts stored in the database. */
export function listSavedTexts() {
  return request("/api/texts");
}

/** Stores a text with its sentence translations (and its own name, if it has one); returns the stored text. */
export function saveText({ text, translations, title }) {
  return request("/api/texts", { method: "POST", body: JSON.stringify({ text, translations, title }) });
}

/** Gives a stored text a new name; returns the stored text. */
export function renameSavedText(id, title) {
  return request(`/api/texts/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ title }) });
}

/** Deletes a stored text. */
export function deleteSavedText(id) {
  return request(`/api/texts/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** Recent texts live only in this browser tab's session until saved. */
export function loadSessionTexts() {
  const items = readJson(sessionStorage, SESSION_KEY, []);
  if (!Array.isArray(items)) return [];
  // Drop malformed entries so a corrupt value can never break rendering.
  return items
    .filter((item) => typeof item?.text === "string")
    .map((item) => ({ ...item, translations: item.translations ?? {} }));
}

/** Persists recent texts for this session, newest first, capped at SESSION_LIMIT. */
export function storeSessionTexts(items) {
  safeSetItem(sessionStorage, SESSION_KEY, JSON.stringify(items.slice(0, SESSION_LIMIT)));
}
