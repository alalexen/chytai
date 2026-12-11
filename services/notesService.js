import { requestJson as request } from "./apiClient.js";

/** Lists all notes, newest first. */
export function listNotes() {
  return request("/api/notes");
}

/** Saves a selected passage as a note; `source` names the text it came from. */
export function createNote({ text, source }) {
  return request("/api/notes", { method: "POST", body: JSON.stringify({ text, source }) });
}

/** Gives a note a new name; returns the note. */
export function renameNote(id, title) {
  return request(`/api/notes/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ title }) });
}

/** Deletes a note. */
export function deleteNote(id) {
  return request(`/api/notes/${encodeURIComponent(id)}`, { method: "DELETE" });
}
