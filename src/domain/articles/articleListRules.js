// The rules every article list applies, shared by the Dexie query and by the
// notice lookup so a pinned entry can never resurface outside the list's scope.
export function matchesArticleListRules(article, feedIdSet, filter = "all") {
  return (
    feedIdSet.has(article.feedId) &&
    article.status !== "removed" &&
    (filter !== "unread" || article.status === "unread") &&
    (filter !== "starred" || article.starred === 1)
  );
}
