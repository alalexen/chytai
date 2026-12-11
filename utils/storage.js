/** Reads JSON from web storage; returns the fallback when it is missing or corrupt. */
export function readJson(storage, key, fallback) {
  try {
    const raw = storage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/** Writes a string to web storage; returns false when it is full or unavailable (private mode). */
export function safeSetItem(storage, key, value) {
  try {
    storage.setItem(key, value);
    return true;
  } catch (error) {
    console.warn(`Could not store "${key}":`, error);
    return false;
  }
}
