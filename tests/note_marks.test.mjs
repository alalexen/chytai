import test from "node:test";
import assert from "node:assert/strict";
import { applyMark, splitByMarks } from "../utils/noteMarks.js";

test("a new underline replaces what it covers and keeps the rest", () => {
  const marks = [{ start: 0, end: 10, color: "red" }];
  assert.deepEqual(applyMark(marks, 3, 6, "blue"), [
    { start: 0, end: 3, color: "red" },
    { start: 3, end: 6, color: "blue" },
    { start: 6, end: 10, color: "red" },
  ]);
});

test("a null colour only clears underlines, partial overlaps are trimmed", () => {
  const marks = [{ start: 0, end: 4, color: "green" }, { start: 8, end: 12, color: "red" }];
  assert.deepEqual(applyMark(marks, 2, 10, null), [
    { start: 0, end: 2, color: "green" },
    { start: 10, end: 12, color: "red" },
  ]);
  assert.deepEqual(applyMark([], 1, 2, "red"), [{ start: 1, end: 2, color: "red" }]);
});

test("splits a text into plain and underlined runs", () => {
  assert.deepEqual(splitByMarks("abcdef", [{ start: 1, end: 3, color: "red" }]), [
    { text: "a", color: null },
    { text: "bc", color: "red" },
    { text: "def", color: null },
  ]);
  assert.deepEqual(splitByMarks("abc", []), [{ text: "abc", color: null }]);
  assert.deepEqual(splitByMarks("abc", [{ start: 0, end: 3, color: "blue" }]), [{ text: "abc", color: "blue" }]);
});
