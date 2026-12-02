import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildNewEntriesNotice,
  noticeUrl,
} from "../../functions/lib/notice.js";
import { normalizeProfile, scoreEntry } from "../../functions/lib/profile.js";

const entry = (id, extra = {}) => ({ id, status: "unread", title: `Entry ${id}`, ...extra });

test("buildNewEntriesNotice summarises a new_entries payload", () => {
  const notice = buildNewEntriesNotice({
    event_type: "new_entries",
    entries: [entry(1), entry(2), entry(3), entry(4)],
  });
  assert.deepEqual(notice, { count: 4, titles: ["Entry 1", "Entry 2", "Entry 3"], url: noticeUrl([1, 2, 3]) });
});

test("buildNewEntriesNotice ignores other event types and empty batches", () => {
  assert.equal(buildNewEntriesNotice({ event_type: "save_entry", entries: [entry(1)] }), null);
  assert.equal(buildNewEntriesNotice({ event_type: "new_entries", entries: [] }), null);
  assert.equal(buildNewEntriesNotice({ event_type: "new_entries" }), null);
  assert.equal(buildNewEntriesNotice(null), null);
});

test("buildNewEntriesNotice only counts unread entries", () => {
  const notice = buildNewEntriesNotice({
    event_type: "new_entries",
    entries: [entry(1), entry(2, { status: "read" }), entry(3)],
  });
  assert.equal(notice.count, 2);
  assert.deepEqual(notice.titles, ["Entry 1", "Entry 3"]);
});

test("buildNewEntriesNotice cleans and truncates titles", () => {
  const longTitle = "x".repeat(200);
  const notice = buildNewEntriesNotice({
    event_type: "new_entries",
    entries: [entry(1, { title: "  spaced \n out  " }), entry(2, { title: longTitle }), entry(3)],
  });
  assert.equal(notice.titles[0], "spaced out");
  assert.equal(notice.titles[1].length, 120);
  assert.ok(notice.titles[1].endsWith("…"));
});

test("buildNewEntriesNotice truncates by code points, never splitting emoji", () => {
  const notice = buildNewEntriesNotice({
    event_type: "new_entries",
    entries: [entry(1, { title: "🚀".repeat(200) })],
  });
  const chars = Array.from(notice.titles[0]);
  assert.equal(chars.length, 120);
  assert.equal(chars.at(-1), "…");
  // Every kept character is a whole code point — no lone surrogates.
  assert.equal(notice.titles[0].isWellFormed(), true);
});

test("buildNewEntriesNotice drops entries without a usable title", () => {
  const notice = buildNewEntriesNotice({
    event_type: "new_entries",
    entries: [entry(1, { title: "" }), entry(2, { title: undefined }), entry(3)],
  });
  assert.equal(notice.count, 3);
  assert.deepEqual(notice.titles, ["Entry 3"]);
});

test("buildNewEntriesNotice leaves out the feeds the device hides", () => {
  const notice = buildNewEntriesNotice(
    {
      event_type: "new_entries",
      feed: { id: 9 },
      entries: [entry(1, { feed_id: 7 }), entry(2, { feed_id: 9 })],
    },
    { hiddenFeedIds: [7] },
  );
  assert.deepEqual(notice, { count: 1, titles: ["Entry 2"], url: noticeUrl([2]) });
});

test("buildNewEntriesNotice returns nothing when the feed itself is hidden", () => {
  const notice = buildNewEntriesNotice(
    {
      event_type: "new_entries",
      feed: { id: 7 },
      entries: [entry(1, { feed_id: 7 })],
    },
    { hiddenFeedIds: [7] },
  );
  assert.equal(notice, null);
});

test("buildNewEntriesNotice keeps visible entries when the webhook feed id differs", () => {
  const notice = buildNewEntriesNotice(
    {
      event_type: "new_entries",
      feed: { id: 7 },
      entries: [entry(1, { feed_id: 5 })],
    },
    { hiddenFeedIds: [7] },
  );
  assert.deepEqual(notice, { count: 1, titles: ["Entry 1"], url: noticeUrl([1]) });
});

test("the link pins only the entries the notice names", () => {
  const notice = buildNewEntriesNotice({
    event_type: "new_entries",
    entries: [entry(1, { title: "" }), entry(2), entry(3)],
  });
  assert.equal(notice.titles.length, 2);
  assert.deepEqual(new URL(notice.url, "https://nextflux.example").searchParams.get("notice"), "2,3");
});

test("a notice without a usable id still opens the unread list", () => {
  assert.equal(noticeUrl(), "?filter=unread");
  assert.equal(noticeUrl([0, -1, Number.NaN, "x"]), "?filter=unread");
  assert.equal(
    new URL(noticeUrl([7]), "https://nextflux.example").searchParams.get("notice"),
    "7",
  );
});

test("buildNewEntriesNotice stays silent when every entry is muted", () => {
  const notice = buildNewEntriesNotice(
    {
      event_type: "new_entries",
      entries: [entry(1, { author: "Jane" }), entry(2, { tags: ["rust"] })],
    },
    {
      profile: { mutedAuthors: ["jane"], mutedTags: ["Rust"], topics: [] },
    },
  );
  assert.equal(notice, null);
});

test("buildNewEntriesNotice keeps only entries its topics match", () => {
  const notice = buildNewEntriesNotice(
    {
      event_type: "new_entries",
      entries: [
        entry(1, { title: "SQLite WAL mode deep dive" }),
        entry(2, { title: "Weekly pasta recipe" }),
      ],
    },
    { profile: { mutedAuthors: [], mutedTags: [], topics: ["sqlite"] } },
  );
  assert.equal(notice.count, 1);
  assert.deepEqual(notice.titles, ["SQLite WAL mode deep dive"]);
});

test("buildNewEntriesNotice orders titles by topic matches", () => {
  const notice = buildNewEntriesNotice(
    {
      event_type: "new_entries",
      entries: [
        entry(1, { title: "sqlite release notes" }),
        entry(2, { title: "sqlite and wal tuning" }),
      ],
    },
    { profile: { mutedAuthors: [], mutedTags: [], topics: ["sqlite", "wal"] } },
  );
  assert.deepEqual(notice.titles, ["sqlite and wal tuning", "sqlite release notes"]);
});

test("buildNewEntriesNotice keeps every entry without a profile", () => {
  const notice = buildNewEntriesNotice(
    { event_type: "new_entries", entries: [entry(1), entry(2)] },
    { profile: null },
  );
  assert.equal(notice.count, 2);
});

test("buildNewEntriesNotice matches CJK topics the client segmented", () => {
  // The client splits "数据库" into the word "数据" with Intl.Segmenter; the
  // worker has no locale data, so it matches that topic as a substring.
  const notice = buildNewEntriesNotice(
    {
      event_type: "new_entries",
      entries: [
        entry(1, { title: "数据库 WAL 模式深入解析" }),
        entry(2, { title: "本周烹饪食谱" }),
      ],
    },
    { profile: { mutedAuthors: [], mutedTags: [], topics: ["数据"] } },
  );
  assert.equal(notice.count, 1);
  assert.deepEqual(notice.titles, ["数据库 WAL 模式深入解析"]);
});

test("buildNewEntriesNotice stays silent for an unmatched CJK topic", () => {
  const notice = buildNewEntriesNotice(
    { event_type: "new_entries", entries: [entry(1, { title: "本周烹饪食谱" })] },
    { profile: { mutedAuthors: [], mutedTags: [], topics: ["数据库"] } },
  );
  assert.equal(notice, null);
});

test("buildNewEntriesNotice keeps Latin topics whole-word", () => {
  const notice = buildNewEntriesNotice(
    {
      event_type: "new_entries",
      entries: [
        entry(1, { title: "article" }),
        entry(2, { title: "art history" }),
      ],
    },
    { profile: { mutedAuthors: [], mutedTags: [], topics: ["art"] } },
  );
  assert.equal(notice.count, 1);
  assert.deepEqual(notice.titles, ["art history"]);
});

test("buildNewEntriesNotice matches a Latin topic between CJK words", () => {
  // Intl.Segmenter splits this title into words on the client, so "ai" is a
  // whole word there even though Han characters are letters too.
  const notice = buildNewEntriesNotice(
    {
      event_type: "new_entries",
      entries: [
        entry(1, { title: "人工智能ai研究" }),
        entry(2, { title: "airline news" }),
      ],
    },
    { profile: { mutedAuthors: [], mutedTags: [], topics: ["ai"] } },
  );
  assert.equal(notice.count, 1);
  assert.deepEqual(notice.titles, ["人工智能ai研究"]);
});

test("buildNewEntriesNotice matches an accented topic whichever way it is encoded", () => {
  const notice = buildNewEntriesNotice(
    {
      event_type: "new_entries",
      entries: [
        // Decomposed: e plus a combining acute.
        entry(1, { title: "cafe\u0301 society" }),
        entry(2, { title: "cafeteria" }),
      ],
    },
    { profile: { mutedAuthors: [], mutedTags: [], topics: ["café"] } },
  );
  assert.equal(notice.count, 1);
  assert.deepEqual(notice.titles, ["cafe\u0301 society"]);
});

test("a long author name survives normalization, an absurd one is dropped", () => {
  const longName = "a".repeat(120);
  const absurdName = "b".repeat(300);
  const profile = normalizeProfile({
    mutedAuthors: [longName, absurdName],
    mutedTags: [],
    topics: [],
  });

  assert.deepEqual(profile.mutedAuthors, [longName]);
  assert.equal(scoreEntry({ author: longName }, profile), 0);
  assert.equal(scoreEntry({ author: absurdName }, profile), 1);
});

test("buildNewEntriesNotice caps titles to the number the link can pin", () => {
  const notice = buildNewEntriesNotice(
    {
      event_type: "new_entries",
      entries: [1, 2, 3, 4, 5].map((id) => entry(id)),
    },
    { maxTitles: 10 },
  );

  assert.equal(notice.titles.length, 3);
  assert.equal(
    new URL(notice.url, "https://nextflux.example").searchParams.get("notice"),
    "1,2,3",
  );
});

test("noticeUrl caps the announced ids at the titles the notice can show", () => {
  // The client pins at most NOTICE_TITLE_LIMIT entries, so a longer list is
  // cut here instead of being dropped silently on the other side.
  assert.equal(
    new URL(noticeUrl([1, 2, 3, 4, 5]), "https://nextflux.example").searchParams.get("notice"),
    "1,2,3",
  );
});
