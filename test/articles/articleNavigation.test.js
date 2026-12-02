import test from "node:test";
import assert from "node:assert/strict";

import {
  getAdjacentArticle,
  getArticleBasePath,
  getArticleClosePath,
  getArticleTransitionDirection,
} from "../../src/domain/articles/articleNavigation.js";

const articles = [{ id: 1 }, { id: 2 }, { id: 3 }];

test("derives article list base paths", () => {
  assert.equal(getArticleBasePath("/feed/2/article/3"), "/feed/2");
  assert.equal(getArticleBasePath("/article/3"), "/");
});

test("closing an article under a settings deep link lands on the plain list", () => {
  // Bare /settings opens the settings modal, so closing must not go there.
  assert.equal(getArticleClosePath("/settings/article/5"), "/");
  assert.equal(getArticleClosePath("/settings/article/5/"), "/");
  // The router matches /Settings case-insensitively, so it is the settings
  // route too and must not be used as the close destination.
  assert.equal(getArticleClosePath("/Settings/article/5"), "/");
  // Every other list keeps its own base path.
  assert.equal(getArticleClosePath("/article/5"), "/");
  assert.equal(getArticleClosePath("/feed/2/article/5"), "/feed/2");
  assert.equal(getArticleClosePath("/foryou/article/5"), "/foryou");
});

test("animation direction follows list order, including reversed sort and route strings", () => {
  assert.equal(getArticleTransitionDirection(articles, "1", "2"), 1);
  assert.equal(getArticleTransitionDirection(articles, "2", "1"), -1);
  const reversed = [...articles].reverse();
  assert.equal(getArticleTransitionDirection(reversed, 3, 2), 1);
  assert.equal(getArticleTransitionDirection(reversed, 2, 3), -1);
  assert.equal(getArticleTransitionDirection(articles, undefined, 1), null);
  assert.equal(getArticleTransitionDirection(articles, 1, 1), null);
  assert.equal(getArticleTransitionDirection(articles, 4, 1), null);
});

test("finds adjacent articles without crossing list boundaries", () => {
  assert.equal(getAdjacentArticle(articles, 2, "previous").id, 1);
  assert.equal(getAdjacentArticle(articles, 2, "next").id, 3);
  assert.equal(getAdjacentArticle(articles, 1, "previous"), null);
  assert.equal(getAdjacentArticle(articles, 3, "next"), null);
});
