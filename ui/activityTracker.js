import { sendActivity } from "../services/activityService.js";

const IDLE_LIMIT_MS = 120_000; // no input for two minutes: the user is away
const FLUSH_EVERY_MS = 60_000;

/**
 * Counts seconds of real activity per mode (the page is visible and the user touched it
 * recently) and the words read, and reports them to the server in small batches.
 * `getMode` returns "read", "study", "trainer" or null for pages that are not counted.
 */
export function createActivityTracker({ getMode }) {
  const seconds = { read: 0, study: 0, trainer: 0 };
  let read = { words: 0, chars: 0 };
  let scanned = 0;
  let lastInputAt = Date.now();

  /** Adds the words and characters of a page shown to the reader to the next report. */
  function addRead({ words, chars }) {
    read = { words: read.words + words, chars: read.chars + chars };
  }

  /** Adds the characters recognized by OCR to the next report. */
  function addScanned(chars) {
    scanned += chars;
  }

  function tick() {
    const mode = getMode();
    const active = document.visibilityState === "visible" && Date.now() - lastInputAt < IDLE_LIMIT_MS;
    if (mode && active) seconds[mode] += 1;
  }

  /** Sends what has been counted since the last report; failed batches are put back. Resolves when done. */
  function flush() {
    const batches = Object.entries(seconds)
      .map(([mode, value]) => ({
        mode,
        seconds: value,
        ...(mode === "read" ? { words: read.words, chars: read.chars, scanned } : {}),
      }))
      .filter((batch) => batch.seconds || batch.words || batch.chars || batch.scanned);
    for (const mode of Object.keys(seconds)) seconds[mode] = 0;
    read = { words: 0, chars: 0 };
    scanned = 0;
    return Promise.all(batches.map((batch) => (
      sendActivity(batch).catch(() => {
        // The server is unavailable: keep the numbers for the next report.
        seconds[batch.mode] += batch.seconds;
        addRead({ words: batch.words ?? 0, chars: batch.chars ?? 0 });
        addScanned(batch.scanned ?? 0);
      })
    )));
  }

  const markInput = () => { lastInputAt = Date.now(); };
  ["pointerdown", "keydown", "scroll", "wheel", "touchstart"].forEach((type) => {
    window.addEventListener(type, markInput, { passive: true, capture: true });
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });
  window.addEventListener("pagehide", flush);
  window.setInterval(tick, 1000);
  window.setInterval(flush, FLUSH_EVERY_MS);

  return { addRead, addScanned, flush };
}
