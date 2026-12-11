import { requestJson } from "./apiClient.js";

/** Pages read per day, as typed in by the user: { "2026-12-11": 5 }. */
export async function fetchPagesByDay() {
  return (await requestJson("/api/manual-pages")).days;
}

/** Stores the pages read on a day (0 clears it). */
export function savePages(day, pages) {
  return requestJson("/api/manual-pages", { method: "POST", body: JSON.stringify({ day, pages }) });
}
