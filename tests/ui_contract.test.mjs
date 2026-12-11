import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
function source(path) {
  return readFileSync(new URL(path, root), "utf8");
}

test("every required DOM reference has an HTML ID", () => {
  const html = source("index.html");
  const elements = source("ui/elements.js");
  const ids = [...elements.matchAll(/requiredElement\("#([^"]+)"\)/g)].map((match) => match[1]);
  const actualIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
  assert.equal(ids.length, new Set(ids).size, "Required element bindings should not repeat");
  for (const id of ids) assert.ok(actualIds.has(id), "Missing HTML element: " + id);
  assert.equal(actualIds.size, [...html.matchAll(/\bid="([^"]+)"/g)].length, "HTML IDs must be unique");
});

test("old inline flashcard and review blocks are removed", () => {
  const html = source("index.html");
  assert.doesNotMatch(html, /id="flashcardsList"/);
  assert.doesNotMatch(html, /id="reviewSection"/);
  assert.match(html, /data-page="saved"/);
  assert.match(html, /data-page="calendar"/);
  assert.match(html, /data-page="day"/);
  assert.match(html, /data-page="study"/);
  assert.match(html, /data-page="trainer"/);
  assert.match(html, /data-page="progress"/);
  assert.match(html, /data-page="notes"/);
  assert.match(html, /id="resumeButton"/);
  assert.match(html, /<h1[^>]*>Read<\/h1>/);
});

test("controller element names are bound", () => {
  const elements = source("ui/elements.js");
  const declared = new Set([...elements.matchAll(/^\s*(\w+): requiredElement/gm)].map((m) => m[1]));
  for (const file of ["vocabularyController", "savedWordsController", "calendarController", "studyController", "wordCards", "trainerController", "progressController", "navigationController", "imageController", "readerController", "notesController", "textsController", "wordPanelController"]) {
    const names = [...source(`ui/${file}.js`).matchAll(/elements\.(\w+)/g)].map((m) => m[1]);
    for (const name of names) assert.ok(declared.has(name), `Unbound UI reference in ${file}: ${name}`);
  }
});
