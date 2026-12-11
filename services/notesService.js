import { requestJson as request } from "./apiClient.js";

/** Lists all notes, newest first. */
export function listNotes() {
  return request("/api/notes");
}

/** Saves a selected passage as a note; `source` names the text it came from. */
export function createNote({ text, source }) {
  return request("/api/notes", { method: "POST", body: JSON.stringify({ text, source }) });
}

/** Changes a note: `patch` holds a new `title` and/or the underlined `marks`; returns the note. */
export function updateNote(id, patch) {
  return request(`/api/notes/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) });
}

/** Deletes a note. */
export function deleteNote(id) {
  return request(`/api/notes/${encodeURIComponent(id)}`, { method: "DELETE" });
}
