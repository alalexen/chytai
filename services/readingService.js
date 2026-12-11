import { sha256Hex } from "../utils/hash.js";
import { requestJson } from "./apiClient.js";

/** Reports a reading page; the server counts it as new only the first time it is ever read. */
export async function recordReadPage({ text, index, words, chars }) {
  const hash = await sha256Hex(text);
  return requestJson("/api/read-pages", {
    method: "POST",
    body: JSON.stringify({ pages: [{ hash, index, words, chars }] }),
  });
}

/** Words on newly read pages per day: { "2026-12-11": 480 }. */
export async function fetchReadWordsByDay() {
  return (await requestJson("/api/read-pages")).days;
}
