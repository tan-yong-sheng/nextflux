import test from "node:test";
import assert from "node:assert/strict";
import { matchesArticleListRules } from "../../src/domain/articles/articleListRules.js";

const feedIds = new Set([1, 2]);
const article = (overrides = {}) => ({
  id: 1,
  feedId: 1,
  status: "unread",
  starred: 0,
  ...overrides,
});

test("keeps in-scope articles the filter allows", () => {
  assert.equal(matchesArticleListRules(article(), feedIds, "unread"), true);
  assert.equal(matchesArticleListRules(article({ status: "read" }), feedIds, "all"), true);
  assert.equal(matchesArticleListRules(article({ starred: 1 }), feedIds, "starred"), true);
});

test("drops articles outside the feed scope", () => {
  assert.equal(matchesArticleListRules(article({ feedId: 99 }), feedIds, "all"), false);
  assert.equal(matchesArticleListRules(article({ feedId: 99 }), new Set(), "all"), false);
});

test("drops removed articles under every filter", () => {
  for (const filter of ["all", "unread", "starred"]) {
    assert.equal(
      matchesArticleListRules(article({ status: "removed" }), feedIds, filter),
      false,
      filter,
    );
  }
});

test("unread keeps only unread and starred keeps only starred", () => {
  assert.equal(matchesArticleListRules(article({ status: "read" }), feedIds, "unread"), false);
  assert.equal(matchesArticleListRules(article(), feedIds, "starred"), false);
  assert.equal(matchesArticleListRules(article({ starred: 1, status: "read" }), feedIds, "starred"), true);
});
