import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

// The device builds the push profile and the Worker enforces it, and the two
// live in separate bundles (src/ vs functions/), so nothing links them. A term
// longer than the Worker's limit is dropped there, which would silently leave
// a mute the app accepted unenforced; the sizes must stay in step.
const limitIn = async (path) => {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  const match = source.match(/const MAX_TERM_CHARS = (\d+);/);
  assert.ok(match, `${path} declares MAX_TERM_CHARS`);
  return Number(match[1]);
};

test("the device and the Worker cap profile terms at the same length", async () => {
  const client = await limitIn("../../src/domain/push/pushProfile.js");
  const worker = await limitIn("../../functions/lib/profile.js");
  assert.equal(client, worker);
  // Long enough for any real author or tag name, short enough that a hundred
  // of them still fit one subscription record.
  assert.ok(client >= 200, `cap is ${client}`);
});
