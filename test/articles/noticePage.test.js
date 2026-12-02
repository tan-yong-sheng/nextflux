import test from "node:test";
import assert from "node:assert/strict";
import { loadNoticeArticlePage } from "../../src/domain/articles/noticePage.js";

const article = (id) => ({ id, title: `Article ${id}` });

// The prefix honours the exclusion the way the repository does: pinned rows
// never come back at their natural position.
function prefixHonouringExclude(ids, excludeIds = new Set()) {
  return ids.filter((id) => !excludeIds.has(id)).map(article);
}

test("pinned entries lead the page and are excluded from the prefix", async () => {
  const calls = [];
  const result = await loadNoticeArticlePage({
    noticeIds: [9, 4],
    feedIds: [1],
    filter: "unread",
    page: 1,
    pageSize: 2,
    sortDirection: "desc",
    sortField: "published_at",
    readPinned: async (ids) => ids.map(article),
    readPrefix: async ({ pageSize, excludeIds }) => {
      calls.push({ pageSize, excludeIds });
      return prefixHonouringExclude([9, 8, 4, 7, 6, 5], excludeIds);
    },
  });

  assert.deepEqual(
    result.articles.map(({ id }) => id),
    [9, 4, 8, 7],
  );
  assert.equal(result.isMore, true);
  assert.equal(result.pinnedCount, 2);
  // The prefix is one sentinel row longer than the page and excludes exactly
  // the pinned ids - dropping that set would list a pinned row twice.
  assert.deepEqual(calls, [{ pageSize: 1 * 2 + 1, excludeIds: new Set([9, 4]) }]);
});

test("later pages keep the pinned entries above a full page of the list", async () => {
  const result = await loadNoticeArticlePage({
    noticeIds: [9],
    feedIds: [1],
    filter: "all",
    page: 2,
    pageSize: 2,
    sortDirection: "desc",
    sortField: "published_at",
    readPinned: async (ids) => ids.map(article),
    readPrefix: async ({ excludeIds }) =>
      prefixHonouringExclude([9, 8, 7, 6, 5, 4], excludeIds),
  });

  assert.deepEqual(
    result.articles.map(({ id }) => id),
    [9, 6, 5],
  );
  assert.equal(result.isMore, true);
});

test("without announced entries the prefix is read unfiltered and unpinned", async () => {
  const calls = [];
  let pinnedReads = 0;
  const result = await loadNoticeArticlePage({
    noticeIds: [],
    feedIds: [1],
    filter: "starred",
    page: 1,
    pageSize: 2,
    sortDirection: "asc",
    sortField: "title",
    readPinned: async () => {
      pinnedReads += 1;
      return [];
    },
    readPrefix: async (args) => {
      calls.push(args);
      return [article(1), article(2), article(3)];
    },
  });

  assert.equal(pinnedReads, 0);
  assert.deepEqual(calls[0].excludeIds, new Set());
  assert.deepEqual(
    result.articles.map(({ id }) => id),
    [1, 2],
  );
  assert.equal(result.isMore, true);
  assert.equal(result.pinnedCount, 0);
});

test("announced entries that no longer match the list stay out entirely", async () => {
  const result = await loadNoticeArticlePage({
    noticeIds: [9, 4],
    feedIds: [1],
    filter: "unread",
    page: 1,
    pageSize: 2,
    sortDirection: "desc",
    sortField: "published_at",
    // The repository filters by feed and status: article 4 was read since.
    readPinned: async (ids) => ids.filter((id) => id === 9).map(article),
    readPrefix: async ({ excludeIds }) =>
      prefixHonouringExclude([9, 8, 7, 6, 5], excludeIds),
  });

  assert.deepEqual(
    result.articles.map(({ id }) => id),
    [9, 8, 7],
  );
  assert.equal(result.pinnedCount, 1);
});
