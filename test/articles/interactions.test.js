import test from "node:test";
import assert from "node:assert/strict";

import {
  entryKey,
  summarizeRows,
} from "../../src/domain/personalization/engagement.js";

test("entryKey prefers the article URL and falls back to the entry id", () => {
  assert.equal(entryKey({ id: 1, url: "https://example.com/a" }), "https://example.com/a");
  assert.equal(entryKey({ id: 1 }), "entry:1");
  assert.equal(entryKey({}), null);
  assert.equal(entryKey(null), null);
});

test("summarizeRows aggregates each kind per article", () => {
  const rows = [
    { key: "a", kind: "opened", at: 100 },
    { key: "a", kind: "opened", at: 300 },
    { key: "a", kind: "dwell", at: 130, dwellMs: 5000 },
    { key: "a", kind: "dwell", at: 400, dwellMs: 2500 },
    { key: "a", kind: "impression", at: 90 },
    { key: "a", kind: "impression", at: 500 },
    { key: "a", kind: "outbound", at: 600 },
    { key: "b", kind: "impression", at: 50 },
  ];

  const byKey = summarizeRows(rows);

  assert.deepEqual(byKey.get("a"), {
    openedAt: 300,
    dwellMs: 7500,
    impressions: 2,
    lastImpressionAt: 500,
    outbound: 1,
  });
  assert.equal(byKey.get("b").impressions, 1);
  assert.equal(byKey.has("c"), false);
});

test("summarizeRows keeps the latest opened timestamp and ignores unknown kinds", () => {
  const byKey = summarizeRows([
    { key: "a", kind: "opened", at: 900 },
    { key: "a", kind: "opened", at: 100 },
    { key: "a", kind: "somethingElse", at: 1000 },
  ]);

  assert.equal(byKey.get("a").openedAt, 900);
  assert.equal(byKey.get("a").impressions, 0);
});
