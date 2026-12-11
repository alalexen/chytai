import test from "node:test";
import assert from "node:assert/strict";

// The tracker talks to the browser; give it the smallest fake page it needs.
const intervals = [];
globalThis.window = {
  addEventListener() {},
  setInterval(callback) { intervals.push(callback); return intervals.length; },
};
globalThis.document = { visibilityState: "visible", addEventListener() {} };
const sent = [];
let failing = false;
globalThis.fetch = async (url, options) => {
  if (failing) throw new Error("offline");
  sent.push({ url, body: JSON.parse(options.body) });
  return { ok: true, json: async () => ({ recorded: true }) };
};

const { createActivityTracker } = await import("../ui/activityTracker.js");

test("reports active seconds with the words and characters read, then starts over", async () => {
  sent.length = 0;
  const tracker = createActivityTracker({ getMode: () => "read" });
  const [tick] = intervals.slice(-2);
  tick();
  tick();
  tracker.addRead({ words: 250, chars: 1200 });
  tracker.addScanned(900);
  await tracker.flush();
  assert.deepEqual(sent.map((item) => item.body), [{ mode: "read", seconds: 2, words: 250, chars: 1200, scanned: 900 }]);
  sent.length = 0;
  await tracker.flush();
  assert.deepEqual(sent, [], "nothing left to report");
});

test("pages that are not timed add no seconds", async () => {
  sent.length = 0;
  const tracker = createActivityTracker({ getMode: () => null });
  const [tick] = intervals.slice(-2);
  tick();
  await tracker.flush();
  assert.deepEqual(sent, []);
});

test("a batch that could not be sent is kept for the next report", async () => {
  sent.length = 0;
  const tracker = createActivityTracker({ getMode: () => "study" });
  const [tick] = intervals.slice(-2);
  tick();
  failing = true;
  await tracker.flush();
  failing = false;
  await tracker.flush();
  assert.deepEqual(sent.map((item) => item.body), [{ mode: "study", seconds: 1 }]);
});
