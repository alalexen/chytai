import test from "node:test";
import assert from "node:assert/strict";
import { collapseWhitespace } from "../utils/hebrew.js";

test("collapses every kind of whitespace into single spaces", () => {
  assert.equal(collapseWhitespace("  שלום \n\n עולם\t!  "), "שלום עולם !");
  assert.equal(collapseWhitespace(" \n "), "");
});
