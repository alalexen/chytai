import assert from "node:assert/strict";
import test from "node:test";

import { enabledLanguages, pickTranslations } from "../utils/languages.js";

const settings = { translationLanguages: ["uk", "en"] };

test("enabledLanguages keeps the user's order and drops unknown codes", () => {
  assert.deepEqual(enabledLanguages({ translationLanguages: ["ru", "xx", "en"] }), ["ru", "en"]);
});

test("pickTranslations returns only the enabled languages", () => {
  const stored = { en: "book", ru: "книга", uk: "книга" };
  assert.deepEqual(pickTranslations(stored, settings), { uk: "книга", en: "book" });
});

test("pickTranslations returns null when an enabled language is missing", () => {
  assert.equal(pickTranslations({ en: "book" }, settings), null);
  assert.equal(pickTranslations(undefined, settings), null);
});
