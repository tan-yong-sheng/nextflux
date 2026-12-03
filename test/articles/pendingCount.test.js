import test from "node:test";
import assert from "node:assert/strict";
import { countPendingRows } from "../../src/domain/articles/pendingCount.js";

const article = (id) => ({ id });

test("rows above the reader are counted when the reader scrolled down", () => {
  // Three rows arrived above the one the reader had already seen.
  const count = countPendingRows({
    articles: [article(9), article(11), article(10), article(8)],
    knownIds: new Set([8]),
    pinnedCount: 0,
    atTop: false,
    previousCount: 1,
  });
  assert.equal(count, 3);
});

test("pinned rows are not counted: they sit above the list all session", () => {
  // One pinned row, then two rows the reader has not seen.
  const count = countPendingRows({
    articles: [article(9), article(11), article(10), article(8)],
    knownIds: new Set([8]),
    pinnedCount: 1,
    atTop: false,
    previousCount: 1,
  });
  assert.equal(count, 2);
});

test("a list of only pinned rows counts nothing", () => {
  const count = countPendingRows({
    articles: [article(9), article(4)],
    knownIds: new Set([9, 4]),
    pinnedCount: 2,
    atTop: false,
    previousCount: 2,
  });
  assert.equal(count, 0);
});

test("at the top of the list nothing is pending", () => {
  const count = countPendingRows({
    articles: [article(11), article(10)],
    knownIds: new Set([8]),
    pinnedCount: 0,
    atTop: true,
    previousCount: 1,
  });
  assert.equal(count, 0);
});

test("the first load has nothing pending", () => {
  const count = countPendingRows({
    articles: [article(9), article(4)],
    knownIds: new Set(),
    pinnedCount: 2,
    atTop: false,
    previousCount: 0,
  });
  assert.equal(count, 0);
});

test("a row that arrives below a known one is not counted", () => {
  const count = countPendingRows({
    articles: [article(9), article(8)],
    knownIds: new Set([8]),
    pinnedCount: 1,
    atTop: false,
    previousCount: 1,
  });
  assert.equal(count, 0);
});

test("when no previously loaded row remains, unknown older rows are not all counted", () => {
  const count = countPendingRows({
    articles: [article(9), article(8)],
    knownIds: new Set([7]),
    pinnedCount: 0,
    atTop: false,
    previousCount: 1,
  });
  assert.equal(count, 0);
});
