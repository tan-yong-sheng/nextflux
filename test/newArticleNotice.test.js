import test from "node:test";
import assert from "node:assert/strict";
import {
  collectNewArticleNotice,
  mergeRefreshedNoticeQueue,
  noticeUrl,
  notificationRunEnabled,
  refreshNoticeStatuses,
} from "../src/domain/notifications/newArticleNotice.js";

const article = (id, overrides = {}) => ({
  id,
  feedId: 1,
  status: "unread",
  title: `Article ${id}`,
  ...overrides,
});

test("collects unread articles from visible feeds", () => {
  const notice = collectNewArticleNotice(
    [article(1), article(2, { status: "read" }), article(3)],
    [{ id: 1, hide_globally: false }],
  );
  assert.deepEqual(notice, {
    count: 2,
    titles: ["Article 1", "Article 3"],
    ids: [1, 3],
  });
});

test("skips hidden feeds unless the user shows them", () => {
  const feeds = [{ id: 1, hide_globally: true }];
  assert.equal(collectNewArticleNotice([article(1)], feeds), null);
  assert.deepEqual(collectNewArticleNotice([article(1)], feeds, true), {
    count: 1,
    titles: ["Article 1"],
    ids: [1],
  });
});

test("ignores articles whose feed is not in the feed list", () => {
  const notice = collectNewArticleNotice(
    [article(1), article(2, { feedId: 99 })],
    [{ id: 1, hide_globally: false }],
  );
  assert.deepEqual(notice, { count: 1, titles: ["Article 1"], ids: [1] });
  assert.equal(collectNewArticleNotice([article(2, { feedId: 99 })], []), null);
});

test("returns null when nothing qualifies", () => {
  assert.equal(collectNewArticleNotice([], []), null);
  assert.equal(
    collectNewArticleNotice([article(1, { status: "read" })], []),
    null,
  );
});

test("limits titles but counts every new article", () => {
  const articles = [1, 2, 3, 4, 5].map((id) => article(id));
  const notice = collectNewArticleNotice(articles, [
    { id: 1, hide_globally: false },
  ]);
  assert.equal(notice.count, 5);
  assert.deepEqual(notice.titles, [
    "Article 1",
    "Article 2",
    "Article 3",
  ]);
  // The pin names the same entries the titles show, never the whole batch.
  assert.deepEqual(notice.ids, [1, 2, 3]);
});

test("the notice link opens the unread list and names the announced entries", () => {
  // Query-only, so the service worker resolves it against the app's own path.
  assert.equal(noticeUrl([4, 9]), "?filter=unread&notice=4%2C9");
  assert.equal(noticeUrl([]), "?filter=unread");
  assert.equal(noticeUrl([0, -1, Number.NaN]), "?filter=unread");
});

test("announces only after opted-in incremental sync with permission", () => {
  const base = {
    enabled: true,
    permission: "granted",
    hadPreviousSync: true,
    historyComplete: true,
  };
  assert.equal(notificationRunEnabled(base), true);
  assert.equal(
    notificationRunEnabled({ ...base, enabled: false }),
    false,
  );
  assert.equal(
    notificationRunEnabled({ ...base, permission: "denied" }),
    false,
  );
  assert.equal(
    notificationRunEnabled({ ...base, permission: "unsupported" }),
    false,
  );
  assert.equal(
    notificationRunEnabled({ ...base, hadPreviousSync: false }),
    false,
  );
  assert.equal(
    notificationRunEnabled({ ...base, historyComplete: false }),
    false,
  );
});
test("refreshes queued articles against the current status", async () => {
  const queued = [
    { id: 1, feedId: 1, status: "unread", title: "Article 1" },
    { id: 2, feedId: 1, status: "unread", title: "Article 2" },
  ];
  const statuses = { 1: "unread", 2: "read" };
  const refreshed = await refreshNoticeStatuses(queued, async (id) =>
    statuses[String(id)] ?? null,
  );
  assert.equal(refreshed.length, 2);
  assert.equal(refreshed[0].status, "unread");
  assert.equal(refreshed[1].status, "read");
});

test("drops a queued article that no longer exists", async () => {
  const queued = [
    { id: 1, feedId: 1, status: "unread", title: "Article 1" },
    { id: 2, feedId: 1, status: "unread", title: "Article 2" },
  ];
  const refreshed = await refreshNoticeStatuses(
    queued,
    async (id) => (String(id) === "1" ? "unread" : null),
  );
  assert.deepEqual(refreshed.map((item) => item.id), [1]);
});

test("keeps the snapshot when the status read fails", async () => {
  const queued = [{ id: 1, feedId: 1, status: "unread", title: "Article 1" }];
  const refreshed = await refreshNoticeStatuses(queued, async () => {
    throw new Error("storage unavailable");
  });
  assert.deepEqual(refreshed, queued);
});

test("a retried notice does not announce an article the user read", async () => {
  const queued = [
    { id: 1, feedId: 1, status: "unread", title: "Article 1" },
    { id: 2, feedId: 1, status: "unread", title: "Article 2" },
  ];
  const statuses = { 1: "read", 2: "unread" };
  const refreshed = await refreshNoticeStatuses(queued, async (id) =>
    statuses[String(id)] ?? null,
  );
  const notice = collectNewArticleNotice(refreshed, [
    { id: 1, hide_globally: false },
  ]);
  assert.deepEqual(notice, { count: 1, titles: ["Article 2"], ids: [2] });
});

test("folds a refresh into a queue another tab rewrote meanwhile", () => {
  const previous = [
    { id: 1, feedId: 1, status: "unread", title: "Article 1" },
    { id: 2, feedId: 1, status: "unread", title: "Article 2" },
  ];
  const refreshed = [
    { ...previous[0], status: "read" },
    previous[1],
  ];
  // The other tab queued article 3 and dropped nothing.
  const latest = [
    { id: 3, feedId: 1, status: "unread", title: "Article 3" },
    previous[0],
    previous[1],
  ];
  assert.deepEqual(mergeRefreshedNoticeQueue(latest, previous, refreshed), [
    latest[0],
    { ...previous[0], status: "read" },
    previous[1],
  ]);
});

test("a refresh does not resurrect entries another tab cleared", () => {
  const previous = [{ id: 1, feedId: 1, status: "unread", title: "Article 1" }];
  const refreshed = [{ ...previous[0], status: "read" }];
  assert.deepEqual(mergeRefreshedNoticeQueue([], previous, refreshed), []);
});

test("a refresh removes an article deleted while another tab wrote", () => {
  const previous = [
    { id: 1, feedId: 1, status: "unread", title: "Article 1" },
    { id: 2, feedId: 1, status: "unread", title: "Article 2" },
  ];
  const refreshed = [previous[0]];
  const latest = [previous[0], previous[1], { id: 3, feedId: 1, status: "unread", title: "Article 3" }];
  assert.deepEqual(mergeRefreshedNoticeQueue(latest, previous, refreshed), [
    previous[0],
    latest[2],
  ]);
});
