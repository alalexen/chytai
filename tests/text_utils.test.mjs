import test from "node:test";
import assert from "node:assert/strict";
import { collapseWhitespace } from "../utils/hebrew.js";
import { sha256Hex } from "../utils/hash.js";

test("collapses every kind of whitespace into single spaces", () => {
  assert.equal(collapseWhitespace("  שלום \n\n עולם\t!  "), "שלום עולם !");
  assert.equal(collapseWhitespace(" \n "), "");
});

test("hashes text as 64 hex characters (the same way the server expects)", async () => {
  assert.equal(
    await sha256Hex("abc"),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
  assert.match(await sha256Hex("שלום"), /^[0-9a-f]{64}$/);
});
