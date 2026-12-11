import { requestJson } from "./apiClient.js";

/**
 * Reports a batch of active time and words read. `keepalive` lets the request finish
 * while the page is closing.
 */
export function sendActivity(batch) {
  return requestJson("/api/activity", {
    method: "POST",
    body: JSON.stringify(batch),
    keepalive: true,
  });
}

/** Loads progress figures for the last `days` days. */
export function fetchStats(days) {
  return requestJson(`/api/stats?days=${encodeURIComponent(days)}`);
}
