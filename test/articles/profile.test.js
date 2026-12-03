import test from "node:test";
import assert from "node:assert/strict";
import {
  buildProfileExport,
  dedupeRows,
  parseProfileExport,
  PROFILE_FORMAT,
} from "../../src/domain/personalization/profile.js";

const at = Date.parse("2024-05-01T10:00:00Z");

test("buildProfileExport keys every row by URL, not by entry id", () => {
  const profile = buildProfileExport({
    interactions: [
      { key: "https://blog.example.com/post/3", kind: "opened", at, dwellMs: 8400 },
      { key: "entry:12345", kind: "impression", at, dwellMs: null },
    ],
    suppressions: [
      { key: "tag:rust", kind: "tag", at, ref: "rust" },
    ],
    starred: ["https://blog.example.com/post/1"],
    minifluxUrl: "https://rss.example.com",
    now: at,
  });

  assert.equal(profile.format, PROFILE_FORMAT);
  assert.equal(profile.version, 1);
  assert.equal(profile.minifluxUrl, "https://rss.example.com");
  // An entry id is local to one Miniflux server, so it never leaves the device.
  assert.equal(profile.interactions.length, 1);
  assert.deepEqual(profile.interactions[0], {
    url: "https://blog.example.com/post/3",
    kind: "opened",
    at: "2024-05-01T10:00:00.000Z",
    dwellMs: 8400,
  });
  assert.deepEqual(profile.suppressions, [
    { key: "tag:rust", kind: "tag", at: "2024-05-01T10:00:00.000Z", ref: "rust" },
  ]);
  assert.deepEqual(profile.signals.starred, ["https://blog.example.com/post/1"]);
});

test("a profile survives a round trip", () => {
  const profile = buildProfileExport({
    interactions: [
      { key: "https://blog.example.com/post/3", kind: "dwell", at, dwellMs: 1200 },
    ],
    suppressions: [{ key: "author:Jane", kind: "author", at }],
    now: at,
  });
  const parsed = parseProfileExport(JSON.stringify(profile));

  assert.deepEqual(parsed.interactions, [
    { key: "https://blog.example.com/post/3", kind: "dwell", at, dwellMs: 1200 },
  ]);
  assert.deepEqual(parsed.suppressions, [
    { key: "author:Jane", kind: "author", at, ref: null },
  ]);
  assert.equal(parsed.dropped, 0);
});

test("parseProfileExport rejects a foreign or newer file", () => {
  assert.throws(
    () => parseProfileExport("{ not json"),
    /invalidProfile/,
  );
  assert.throws(
    () => parseProfileExport(JSON.stringify({ format: "something-else" })),
    /notAProfile/,
  );
  assert.throws(
    () =>
      parseProfileExport(
        JSON.stringify({ format: PROFILE_FORMAT, version: 99 }),
      ),
    /unsupportedVersion/,
  );
});

test("parseProfileExport drops rows it cannot key or date", () => {
  const parsed = parseProfileExport(
    JSON.stringify({
      format: PROFILE_FORMAT,
      version: 1,
      interactions: [
        { url: "", kind: "opened", at: "2024-05-01T10:00:00Z" },
        { url: "https://blog.example.com/a", kind: "opened", at: "not a date" },
        { url: "https://blog.example.com/b", kind: "opened" },
        { url: "https://blog.example.com/c", kind: "opened", at: "2024-05-01T10:00:00Z" },
      ],
    }),
  );

  assert.deepEqual(
    parsed.interactions.map((row) => row.key),
    ["https://blog.example.com/c"],
  );
  assert.equal(parsed.dropped, 3);
});

test("parseProfileExport rejects entry ids, negative dwell and malformed versions", () => {
  const parsed = parseProfileExport(
    JSON.stringify({
      format: PROFILE_FORMAT,
      version: 1,
      interactions: [
        // A Miniflux entry id means nothing on another server.
        { url: "entry:12345", kind: "opened", at: "2024-05-01T10:00:00Z" },
        {
          url: "https://blog.example.com/a",
          kind: "dwell",
          at: "2024-05-01T10:00:00Z",
          dwellMs: -500,
        },
      ],
    }),
  );

  assert.deepEqual(parsed.interactions, [
    {
      key: "https://blog.example.com/a",
      kind: "dwell",
      at: Date.parse("2024-05-01T10:00:00Z"),
      dwellMs: null,
    },
  ]);
  assert.equal(parsed.dropped, 1);

  for (const version of [null, -1, 1.5, "1"]) {
    assert.throws(
      () => parseProfileExport(JSON.stringify({ format: PROFILE_FORMAT, version })),
      /unsupportedVersion/,
    );
  }
});

test("duplicate rows of the same kind and instant collapse to one", () => {
  const rows = dedupeRows([
    { key: "https://a", kind: "opened", at: 1 },
    { key: "https://a", kind: "opened", at: 1 },
    { key: "https://a", kind: "opened", at: 2 },
    { key: "https://b", kind: "opened", at: 1 },
  ]);

  assert.equal(rows.length, 3);
});
