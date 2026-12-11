import assert from "node:assert/strict";
import test from "node:test";

import { readJson, safeSetItem } from "../utils/storage.js";

const storageWith = (items) => ({
  getItem: (key) => (key in items ? items[key] : null),
  setItem: (key, value) => { items[key] = value; },
});

test("readJson parses stored JSON", () => {
  assert.deepEqual(readJson(storageWith({ a: '{"x":1}' }), "a", null), { x: 1 });
});

test("readJson falls back for missing or corrupt values", () => {
  assert.deepEqual(readJson(storageWith({}), "a", []), []);
  assert.deepEqual(readJson(storageWith({ a: "{broken" }), "a", []), []);
});

test("safeSetItem reports success and swallows quota errors", () => {
  assert.equal(safeSetItem(storageWith({}), "a", "1"), true);
  const full = { setItem() { throw new Error("QuotaExceededError"); } };
  const originalWarn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(safeSetItem(full, "a", "1"), false);
  } finally {
    console.warn = originalWarn;
  }
});
