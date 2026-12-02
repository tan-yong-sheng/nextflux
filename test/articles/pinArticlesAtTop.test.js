import test from "node:test";
import assert from "node:assert/strict";
import { pinArticlesAtTop } from "../../src/domain/articles/pinArticlesAtTop.js";

const article = (id) => ({ id });
const ids = (articles) => articles.map(({ id }) => id);

test("an unpinned page keeps the sorted window and its sentinel", () => {
  const prefix = [1, 2, 3, 4, 5].map(article);
  assert.deepEqual(pinArticlesAtTop(prefix, [], { page: 1, pageSize: 2 }), {
    articles: [article(1), article(2)],
    isMore: true,
    pinnedCount: 0,
  });
  assert.deepEqual(pinArticlesAtTop(prefix, [], { page: 2, pageSize: 2 }), {
    articles: [article(3), article(4)],
    isMore: true,
    pinnedCount: 0,
  });
});

test("pinned entries lead in the notice's order and the page stays full", () => {
  // The query excludes the pinned entries, so the prefix holds 2, 3, 5, ...
  const prefix = [2, 3, 5, 6, 7, 8, 10, 11].map(article);
  const pinned = [article(9), article(4), article(1)];
  const { articles, isMore } = pinArticlesAtTop(prefix, pinned, {
    page: 1,
    pageSize: 3,
  });
  assert.deepEqual(ids(articles), [9, 4, 1, 2, 3, 5]);
  assert.equal(isMore, true);
});

test("a pinned entry never appears twice, on any page", () => {
  // Page 2 of the same list: the pinned ids are not in the prefix at all.
  const prefix = [2, 3, 5, 6, 7, 8, 10, 11, 12, 13].map(article);
  const pinned = [article(9), article(4), article(1)];
  const { articles, isMore } = pinArticlesAtTop(prefix, pinned, {
    page: 2,
    pageSize: 3,
  });
  assert.deepEqual(ids(articles), [9, 4, 1, 6, 7, 8]);
  assert.equal(new Set(ids(articles)).size, ids(articles).length);
  assert.equal(isMore, true);
});

test("an entry the notice names twice is listed once", () => {
  const prefix = [2, 3].map(article);
  const { articles } = pinArticlesAtTop(prefix, [article(1), article(1)], {
    page: 1,
    pageSize: 2,
  });
  assert.deepEqual(ids(articles), [1, 2, 3]);
});

test("pinned entries the list no longer holds are still shown", () => {
  const prefix = [1, 2, 3].map(article);
  const { articles } = pinArticlesAtTop(prefix, [article(42)], {
    page: 1,
    pageSize: 2,
  });
  assert.deepEqual(ids(articles), [42, 1, 2]);
});

test("the last page stops loading more once the list is exhausted", () => {
  const prefix = [1, 2].map(article);
  const { articles, isMore } = pinArticlesAtTop(prefix, [], {
    page: 1,
    pageSize: 5,
  });
  assert.deepEqual(ids(articles), [1, 2]);
  assert.equal(isMore, false);
});
