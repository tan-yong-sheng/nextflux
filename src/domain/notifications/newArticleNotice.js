// Pure rules for the new-article notification, kept out of browser code.
import { hiddenFeedIds } from "./hiddenFeeds.js";

export const NOTICE_TITLE_LIMIT = 3;

/**
 * A run may announce new articles only when the user opted in, permission is
 * granted, and incremental sync was already established. The initial history
 * bootstrap would otherwise announce every retained article at once.
 */
export function notificationRunEnabled({
  enabled,
  permission,
  hadPreviousSync,
  historyComplete,
}) {
  return Boolean(
    enabled &&
      permission === "granted" &&
      hadPreviousSync &&
      historyComplete,
  );
}

/**
 * Reduce synced articles to what the user should be told about: unread entries
 * from feeds that are visible in the sidebar. Returns null when nothing qualifies.
 */
export function collectNewArticleNotice(
  articles,
  feeds,
  showHiddenFeeds = false,
) {
  if (!articles?.length) return null;
  const feedIds = new Set(feeds.map((feed) => String(feed.id)));
  // The same rule the device reports to the push server, so a pushed notice
  // and a local one hide exactly the same feeds.
  const hidden = showHiddenFeeds
    ? null
    : new Set(hiddenFeedIds(feeds).map((id) => String(id)));
  const relevant = articles.filter(
    (article) =>
      article.status === "unread" &&
      feedIds.has(String(article.feedId)) &&
      !hidden?.has(String(article.feedId)),
  );
  if (!relevant.length) return null;
  return {
    count: relevant.length,
    titles: relevant
      .filter((article) => article.title)
      .slice(0, NOTICE_TITLE_LIMIT)
      .map((article) => article.title),
  };
}

/**
 * Re-read the status of queued notice articles before they are announced.
 *
 * A retry reuses articles queued by an earlier run, and the queued status is
 * only a snapshot: the user may have read the article since. `getStatus`
 * resolves the current status for an id, or null when the article is gone. A
 * failed read keeps the snapshot so a transient storage error cannot silently
 * drop the notice.
 */
export async function refreshNoticeStatuses(articles, getStatus) {
  const refreshed = [];
  for (const article of articles ?? []) {
    let status;
    try {
      status = await getStatus(article.id);
    } catch {
      status = article.status;
    }
    if (status === null || status === undefined) continue;
    refreshed.push({ ...article, status });
  }
  return refreshed;
}