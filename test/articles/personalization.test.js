import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSignals,
  countSignals,
  hasEnoughSignal,
  mediaFraction,
  rankChronological,
  rankForYou,
  toMs,
  tokenize,
} from "../../src/domain/personalization/personalization.js";

const article = (props) => ({
  id: 1,
  feedId: 1,
  title: "Some title",
  status: "unread",
  starred: 0,
  published_at: "2024-01-01T00:00:00Z",
  created_at: "2024-01-01T00:00:00Z",
  ...props,
});

test("toMs accepts RFC3339 strings and epoch numbers", () => {
  assert.equal(toMs("2024-01-01T00:00:00Z"), Date.parse("2024-01-01T00:00:00Z"));
  assert.equal(toMs(1704067200000), 1704067200000);
  assert.equal(toMs("not a date"), 0);
  assert.equal(toMs(undefined), 0);
});

test("tokenize drops short words, stop words and punctuation", () => {
  assert.deepEqual(tokenize("How to use SQLite WAL mode!"), [
    "sqlite",
    "mode",
  ]);
  assert.deepEqual(tokenize(""), []);
});

test("tokenize keeps non-latin words", () => {
  assert.deepEqual(tokenize("数据库 迁移"), ["数据", "迁移"]);
});

test("tokenize keeps combining marks", () => {
  assert.deepEqual(tokenize("डेटाबेस माइग्रेशन"), ["डेटाबेस", "माइग्रेशन"]);
});

test("tokenize segments CJK titles written without spaces", () => {
  const tokens = tokenize("苹果发布新款手机数据库迁移方案");

  assert.equal(tokens.includes("苹果"), true);
  assert.equal(tokens.includes("数据"), true);
  assert.equal(tokens.includes("迁移"), true);
  assert.equal(tokens.includes("苹果发布新款手机数据库迁移方案"), false);
});

test("buildSignals collects topics from starred titles and reads per feed", () => {
  const signals = buildSignals({
    articles: [
      article({ id: 1, starred: 1, title: "SQLite WAL mode explained" }),
      article({ id: 2, starred: 1, title: "SQLite performance" }),
      article({ id: 3, status: "read", feedId: 2 }),
      article({ id: 4, status: "read", feedId: 2 }),
      article({ id: 5, status: "removed", starred: 1, title: "Removed junk" }),
    ],
  });

  assert.equal(signals.starredCount, 2);
  assert.equal(signals.topicCounts.get("sqlite"), 2);
  assert.equal(signals.feedReadCounts.get(2), 2);
  assert.equal(signals.maxFeedReads, 2);
  assert.equal(signals.hasSignal, true);
});

test("buildSignals counts a starred and read article for both signals", () => {
  const signals = buildSignals({
    articles: [
      article({ id: 1, starred: 1, status: "read", feedId: 1, title: "SQLite WAL mode" }),
      article({ id: 2, starred: 1, status: "read", feedId: 1, title: "SQLite tuning" }),
    ],
  });

  assert.equal(signals.starredCount, 2);
  assert.equal(signals.feedReadCounts.get(1), 2);
  assert.equal(signals.topicCounts.get("sqlite"), 2);
});

test("buildSignals drops topics seen in only one starred title", () => {
  const signals = buildSignals({
    articles: [
      article({ id: 1, starred: 1, title: "SQLite WAL mode explained" }),
      article({ id: 2, starred: 1, title: "SQLite performance" }),
    ],
  });

  assert.equal(signals.topicCounts.has("sqlite"), true);
  assert.equal(signals.topicCounts.has("mode"), false);
  assert.equal(signals.topicCounts.has("explained"), false);
});

test("buildSignals keeps single-star topics when there is only one star", () => {
  const signals = buildSignals({
    articles: [article({ id: 1, starred: 1, title: "SQLite WAL mode" })],
  });

  assert.equal(signals.topicCounts.has("sqlite"), true);
});

test("buildSignals counts a repeated word once per starred title", () => {
  const signals = buildSignals({
    articles: [
      article({ id: 1, starred: 1, title: "SQLite SQLite tuning" }),
      article({ id: 2, starred: 1, title: "Other news" }),
    ],
  });

  assert.equal(signals.topicCounts.has("sqlite"), false);
});

test("buildSignals reports no signal for a fresh install", () => {
  const signals = buildSignals({ articles: [article({})] });
  assert.equal(signals.starredCount, 0);
  assert.equal(signals.maxFeedReads, 0);
  assert.equal(signals.hasSignal, false);
});

test("rankForYou skips read, starred and removed articles", () => {
  const signals = buildSignals({
    articles: [article({ id: 1, starred: 1, title: "SQLite WAL mode" })],
  });
  const ranked = rankForYou({
    signals,
    articles: [
      article({ id: 10, title: "SQLite WAL mode" }),
      article({ id: 11, title: "SQLite WAL mode", status: "read" }),
      article({ id: 12, title: "SQLite WAL mode", starred: 1 }),
      article({ id: 13, title: "SQLite WAL mode", status: "removed" }),
    ],
  });

  assert.deepEqual(
    ranked.map((item) => item.article.id),
    [10],
  );
});

test("rankForYou ranks topic matches above unrelated headlines", () => {
  const signals = buildSignals({
    articles: [article({ id: 1, starred: 1, title: "SQLite WAL mode" })],
  });
  const ranked = rankForYou({
    signals,
    now: Date.parse("2024-01-02T00:00:00Z"),
    articles: [
      article({ id: 20, title: "Cooking pasta at home" }),
      article({ id: 21, title: "Advanced SQLite tuning" }),
    ],
  });

  assert.deepEqual(
    ranked.map((item) => item.article.id),
    [21, 20],
  );
  assert.deepEqual(ranked[0].reasons, [{ type: "topic", term: "sqlite" }]);
});

test("rankForYou drops articles from feeds that are muted either way", () => {
  const signals = buildSignals({
    articles: [article({ id: 1, starred: 1, title: "SQLite WAL mode" })],
  });
  const feedStates = new Map([
    [7, { hideGlobally: true, disabled: false }],
    [8, { hideGlobally: false, disabled: true }],
  ]);
  const ranked = rankForYou({
    signals,
    feedStates,
    articles: [
      article({ id: 70, feedId: 7, title: "Advanced SQLite tuning" }),
      article({ id: 80, feedId: 8, title: "Advanced SQLite tuning" }),
      article({ id: 90, feedId: 9, title: "Advanced SQLite tuning" }),
    ],
  });

  assert.deepEqual(
    ranked.map((item) => item.article.id),
    [90],
  );
});

test("rankForYou demotes an article seen but never opened", () => {
  const signals = buildSignals({
    articles: [article({ id: 1, starred: 1, title: "SQLite WAL mode" })],
  });
  const engagement = new Map([
    [
      "https://example.com/skipped",
      {
        openedAt: null,
        dwellMs: 0,
        impressions: 3,
        lastImpressionAt: Date.parse("2024-01-01T12:00:00Z"),
      },
    ],
  ]);
  const ranked = rankForYou({
    signals,
    engagement,
    now: Date.parse("2024-01-02T00:00:00Z"),
    articles: [
      article({
        id: 30,
        url: "https://example.com/skipped",
        title: "Advanced SQLite tuning",
      }),
      article({
        id: 31,
        url: "https://example.com/fresh",
        title: "Advanced SQLite tuning",
      }),
    ],
  });

  assert.deepEqual(
    ranked.map((item) => item.article.id),
    [31, 30],
  );
});

test("rankForYou excludes articles whose author or tag is muted", () => {
  const signals = buildSignals({
    articles: [article({ id: 1, starred: 1, title: "SQLite WAL mode" })],
  });
  const suppressions = new Map([
    ["author:Jane", { key: "author:Jane", kind: "author" }],
    ["tag:rust", { key: "tag:rust", kind: "tag" }],
  ]);
  const ranked = rankForYou({
    signals,
    suppressions,
    now: Date.parse("2024-01-02T00:00:00Z"),
    articles: [
      article({ id: 70, title: "Advanced SQLite tuning", author: "Jane" }),
      article({ id: 71, title: "Advanced SQLite tuning", tags: ["rust"] }),
      article({ id: 72, title: "Advanced SQLite tuning", author: "John", tags: ["sqlite"] }),
    ],
  });

  assert.deepEqual(
    ranked.map((item) => item.article.id),
    [72],
  );
});

test("rankForYou discounts the content class the reader already consumes", () => {
  const signals = buildSignals({
    articles: [
      article({ id: 1, status: "read" }),
      article({ id: 2, status: "read" }),
      article({ id: 3, status: "read" }),
    ],
  });
  // Three read prose pieces and no media, so the prose discount is 1/2 while
  // the media discount stays 1.
  const ranked = rankForYou({
    signals,
    now: Date.parse("2024-01-02T00:00:00Z"),
    articles: [
      // The prose piece has the larger id, which the tie-break prefers, so the
      // discount is the only thing that can put the media piece first.
      article({ id: 41, title: "Unrelated headline" }),
      article({
        id: 40,
        title: "Unrelated headline",
        enclosures: [{ mime_type: "audio/mpeg", media_progression: 0 }],
      }),
    ],
  });

  assert.deepEqual(
    ranked.map((item) => item.article.id),
    [40, 41],
  );
  assert.ok(
    ranked[0].score > ranked[1].score,
    "the consumed content class must score lower, not just order lower",
  );
});

test("rankForYou spreads near-identical titles apart", () => {
  const signals = buildSignals({
    articles: [
      article({ id: 1, starred: 1, title: "SQLite WAL mode" }),
      article({ id: 2, status: "read", feedId: 5 }),
    ],
  });
  const copies = [50, 51, 52, 53, 54].map((id) =>
    article({ id, title: "Advanced SQLite tuning" }),
  );
  const ranked = rankForYou({
    signals,
    now: Date.parse("2024-01-02T00:00:00Z"),
    articles: [
      ...copies,
      article({ id: 60, feedId: 5, title: "Cooking pasta at home" }),
    ],
  });

  // One SQLite copy leads, then the fewer-similarity article, then the rest of
  // the copies: near-duplicates do not stack at the top of the list.
  assert.equal(ranked[0].article.title, "Advanced SQLite tuning");
  assert.equal(ranked[1].article.id, 60);
  assert.deepEqual(
    ranked.slice(2).map((item) => item.article.title),
    ["Advanced SQLite tuning", "Advanced SQLite tuning", "Advanced SQLite tuning", "Advanced SQLite tuning"],
  );
});

test("rankForYou does not promote a skipped near-duplicate over a dissimilar article", () => {
  const engagement = new Map(
    [50, 51, 52].map((id) => [
      `https://example.com/skipped-${id}`,
      {
        openedAt: null,
        dwellMs: 0,
        impressions: 2,
        lastImpressionAt: Date.parse("2024-01-01T12:00:00Z"),
      },
    ]),
  );
  const signals = buildSignals({
    articles: [article({ id: 1, starred: 1, title: "SQLite WAL mode" })],
  });
  const ranked = rankForYou({
    signals,
    engagement,
    now: Date.parse("2024-01-02T00:00:00Z"),
    articles: [
      article({
        id: 50,
        url: "https://example.com/skipped-50",
        title: "Advanced gardening tips",
      }),
      article({
        id: 51,
        url: "https://example.com/skipped-51",
        title: "Advanced gardening tips",
      }),
      article({
        id: 52,
        url: "https://example.com/skipped-52",
        title: "Completely unrelated old post",
        published_at: "2020-01-01T00:00:00Z",
        created_at: "2020-01-01T00:00:00Z",
      }),
    ],
  });

  // The duplicate copy is penalised for redundancy even though its raw score
  // is negative: multiplying it would make it look better than the unrelated
  // article, which is the bug this guards.
  assert.deepEqual(
    ranked.map((item) => item.article.id),
    [51, 52, 50],
  );
});

test("rankForYou falls back to recency when no unread article matches", () => {
  const signals = buildSignals({
    articles: [
      article({ id: 1, starred: 1, title: "SQLite WAL mode" }),
      article({ id: 2, status: "read", feedId: 9 }),
    ],
  });
  const ranked = rankForYou({
    signals,
    articles: [
      article({
        id: 30,
        feedId: 12,
        title: "Gardening in July",
        published_at: "2024-06-01T00:00:00Z",
      }),
      article({
        id: 31,
        feedId: 12,
        title: "Bread baking",
        published_at: "2024-01-01T00:00:00Z",
      }),
    ],
  });

  assert.deepEqual(
    ranked.map((item) => item.article.id),
    [30, 31],
  );
});

test("rankForYou ranks topic matches above feed matches", () => {
  const signals = buildSignals({
    articles: [
      article({ id: 1, starred: 1, title: "SQLite WAL mode" }),
      article({ id: 2, status: "read", feedId: 7 }),
      article({ id: 3, status: "read", feedId: 7 }),
    ],
  });
  const ranked = rankForYou({
    signals,
    articles: [
      article({ id: 21, feedId: 7, title: "Advanced SQLite tuning" }),
      article({ id: 22, feedId: 7, title: "Unrelated headline" }),
    ],
  });

  assert.deepEqual(
    ranked.map((item) => item.article.id),
    [21, 22],
  );
  assert.deepEqual(ranked[0].reasons, [
    { type: "topic", term: "sqlite" },
    { type: "feed", feedId: 7 },
  ]);
});

test("rankForYou adds a feed reason for feeds the reader reads often", () => {
  const signals = buildSignals({
    articles: [
      article({ id: 1, status: "read", feedId: 7 }),
      article({ id: 2, status: "read", feedId: 7 }),
    ],
  });
  const ranked = rankForYou({
    signals,
    articles: [article({ id: 30, feedId: 7, title: "Unrelated headline" })],
  });

  assert.equal(ranked.length, 1);
  assert.deepEqual(ranked[0].reasons, [{ type: "feed", feedId: 7 }]);
});

test("rankForYou falls back to recency when there is no signal", () => {
  const signals = buildSignals({ articles: [] });
  const ranked = rankForYou({
    signals,
    articles: [
      // Ids run against the dates, so only publishedAt can produce this order.
      article({ id: 45, title: "Older", published_at: "2024-01-01T00:00:00Z" }),
      article({ id: 44, title: "Newer", published_at: "2024-06-01T00:00:00Z" }),
    ],
  });

  assert.deepEqual(
    ranked.map((item) => item.article.id),
    [44, 45],
  );
});

test("rankForYou respects the limit", () => {
  const signals = buildSignals({
    articles: [article({ id: 1, starred: 1, title: "SQLite WAL mode" })],
  });
  const ranked = rankForYou({
    signals,
    limit: 1,
    articles: [
      article({ id: 50, title: "SQLite WAL mode" }),
      article({ id: 51, title: "SQLite WAL mode" }),
      article({ id: 52, title: "Unrelated" }),
    ],
  });

  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].article.id, 51);
});

test("rankForYou returns nothing without signals", () => {
  assert.deepEqual(
    rankForYou({ articles: [article({ id: 60 })] }),
    [],
  );
});

test("mediaFraction is a clamped share of the enclosure progress", () => {
  assert.equal(
    mediaFraction(
      article({ reading_time: 10, enclosures: [{ media_progression: 300 }] }),
    ),
    0.5,
  );
  assert.equal(
    mediaFraction(
      article({ reading_time: 10, enclosures: [{ media_progression: 9999 }] }),
    ),
    1,
  );
  assert.equal(
    mediaFraction(
      article({ reading_time: 10, enclosures: [{ media_progression: 0 }] }),
    ),
    0,
  );
});

test("mediaFraction treats unknown duration as complete once played", () => {
  assert.equal(
    mediaFraction(article({ reading_time: 0, enclosures: [{ media_progression: 5 }] })),
    1,
  );
  assert.equal(
    mediaFraction(article({ reading_time: 0, enclosures: [{ media_progression: 0 }] })),
    0,
  );
  assert.equal(mediaFraction(article({ enclosures: [] })), 0);
});

test("countSignals counts stars, shares, completed media and opens", () => {
  const summary = countSignals({
    articles: [
      article({ id: 1, starred: 1 }),
      article({ id: 2, share_code: "abc" }),
      article({
        id: 3,
        reading_time: 10,
        enclosures: [{ media_progression: 600 }],
      }),
      article({ id: 4 }),
    ],
    openedCount: 2,
  });

  assert.deepEqual(summary, {
    starred: 1,
    shared: 1,
    mediaCompleted: 1,
    opened: 2,
    signalCount: 5,
  });
  assert.equal(hasEnoughSignal(summary.signalCount), true);
});

test("hasEnoughSignal gates below the threshold", () => {
  assert.equal(hasEnoughSignal(4), false);
  assert.equal(hasEnoughSignal(5), true);
  assert.equal(hasEnoughSignal(5, 10), false);
});

test("rankChronological returns unread articles newest first", () => {
  const ranked = rankChronological({
    articles: [
      article({ id: 1, published_at: "2024-01-01T00:00:00Z" }),
      article({ id: 2, published_at: "2024-03-01T00:00:00Z" }),
      article({ id: 3, status: "read", published_at: "2024-04-01T00:00:00Z" }),
      article({ id: 4, starred: 1, published_at: "2024-05-01T00:00:00Z" }),
    ],
  });

  assert.deepEqual(
    ranked.map((item) => item.article.id),
    [2, 1],
  );
  assert.equal(ranked[0].score, 0);
  assert.deepEqual(ranked[0].reasons, []);
});
