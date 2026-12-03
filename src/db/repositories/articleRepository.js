import { db } from "@/db/database.js";
import { reportError } from "@/lib/errors.js";
import { matchesArticleListRules } from "@/domain/articles/articleListRules.js";

export const addArticles = (articles) => db.articles.bulkPut(articles);

export function markUnreadArticlesAsRead(feedIds) {
  const targetFeedIds = new Set(feedIds.map(Number));
  if (targetFeedIds.size === 0) return 0;

  return db.articles
    .where("status")
    .equals("unread")
    .and((article) => targetFeedIds.has(article.feedId))
    .modify({ status: "read" });
}

export const deleteArticlesByFeedId = (feedId) =>
  db.articles.where("feedId").equals(feedId).delete();

export const getUnreadCount = (feedId) =>
  db.articles.where(["status", "feedId"]).equals(["unread", feedId]).count();

export const getStarredCount = (feedId) =>
  db.articles.where(["starred", "feedId"]).equals([1, feedId]).count();

export function getArticlesCount(feedIds, filter = "all") {
  let query;
  if (filter === "unread") {
    query = db.articles
      .where("feedId")
      .anyOf(feedIds)
      .and((article) => article.status === "unread");
  } else if (filter === "starred") {
    query = db.articles
      .where("feedId")
      .anyOf(feedIds)
      .and((article) => article.starred === 1);
  } else {
    query = db.articles
      .where("feedId")
      .anyOf(feedIds)
      .and((article) => article.status !== "removed");
  }
  return query.count();
}

// A Dexie collection is thenable, so this stays a plain function: an `async`
// wrapper would resolve to the whole table instead of handing back the query.
// `excludeIds` keeps entries a notification pinned at the top out of their
// natural position, so a page never lists the same entry twice.
function selectArticles(
  feedIds,
  filter = "all",
  sortDirection = "desc",
  sortField = "published_at",
  excludeIds = null,
) {
  if (!feedIds.length) return null;
  const feedIdSet = new Set(feedIds);
  const excluded = excludeIds ?? new Set();
  let collection = db.articles.orderBy(sortField);
  if (sortDirection === "desc") collection = collection.reverse();
  return collection.filter(
    (article) =>
      matchesArticleListRules(article, feedIdSet, filter) &&
      !excluded.has(article.id),
  );
}

export async function getArticlesByPage(
  feedIds,
  filter = "all",
  page = 1,
  pageSize = 30,
  sortDirection = "desc",
  sortField = "published_at",
  excludeIds = null,
) {
  const selection = selectArticles(
    feedIds,
    filter,
    sortDirection,
    sortField,
    excludeIds,
  );
  if (!selection) return [];
  return selection
    .offset((page - 1) * pageSize)
    .limit(pageSize)
    .toArray();
}

// A notification names the entries it announced. They are read under the same
// feed and filter rules as the list they are pinned to, so an entry the reader
// hid or already read never comes back through the notification. `bulkGet`
// reads only the named rows instead of scanning the whole collection.
export async function getArticlesByIds(ids, feedIds = [], filter = "all") {
  const wanted = [
    ...new Set(
      ids
        .map((id) => Number(id))
        .filter((id) => Number.isSafeInteger(id) && id > 0),
    ),
  ];
  if (wanted.length === 0 || feedIds.length === 0) return [];
  const feedIdSet = new Set(feedIds);
  const records = await db.articles.bulkGet(wanted);
  const found = new Map();
  for (const article of records) {
    if (
      article &&
      matchesArticleListRules(article, feedIdSet, filter) &&
      !found.has(article.id)
    ) {
      found.set(article.id, article);
    }
  }
  // Keep the notification's own order, once per entry: it lists the newest
  // entry first, and a repeated id must not pin the same row twice.
  return wanted.map((id) => found.get(id)).filter(Boolean);
}

export async function getArticleById(id) {
  const article = await db.articles.get(Number.parseInt(id, 10));
  if (!article) return null;
  const feed = await db.feeds.get(article.feedId);
  return { ...article, feed };
}

export async function searchArticles(
  keyword,
  showHiddenFeeds = false,
  sortField = "published_at",
) {
  try {
    const feeds = await db.feeds.toArray();
    const visibleFeedIds = feeds
      .filter((feed) => showHiddenFeeds || !feed.hide_globally)
      .map((feed) => feed.id);
    const articles = await db.articles
      .where("feedId")
      .anyOf(visibleFeedIds)
      .filter(
        (article) =>
          article.title &&
          article.title.toLowerCase().includes(keyword.toLowerCase()),
      )
      .sortBy(sortField);
    return articles.reverse();
  } catch (error) {
    throw reportError(error, "articles.search");
  }
}

export const updateArticleFields = (id, changes) =>
  db.articles.update(id, changes);
export const updateArticleStatuses = (ids, status) =>
  db.articles.where("id").anyOf(ids).modify({ status });
