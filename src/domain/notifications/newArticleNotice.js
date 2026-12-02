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
  // The notice shows at most NOTICE_TITLE_LIMIT titles; the ids name the same
  // entries so a tap can pin them above the list.
  const shown = relevant
    .filter((article) => article.title)
    .slice(0, NOTICE_TITLE_LIMIT);
  return {
    count: relevant.length,
    titles: shown.map((article) => article.title),
    ids: shown.map((article) => article.id),
  };
}

/**
 * The link a notice carries: the unread list with the announced entries named
 * so the app can pin them. It is query-only so the service worker resolves it
 * against the app's own path. functions/lib/notice.js builds the same shape
 * for pushed notices.
 */
export function noticeUrl(ids = []) {
  const params = new URLSearchParams({ filter: "unread" });
  const announced = ids
    .map((id) => Number(id))
    .filter((id) => Number.isSafeInteger(id) && id > 0);
  if (announced.length > 0) params.set("notice", announced.join(","));
  return `?${params.toString()}`;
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

/**
 * Fold a refreshed queue into the queue as it stands now.
 *
 * `previous` is the snapshot that was refreshed and `refreshed` its result, so
 * an id missing from `refreshed` was deleted and a status in it is current. The
 * queue can be rewritten while the status reads are in flight (browsers without
 * Web Locks run tabs side by side), so the result must not overwrite entries it
 * never saw: `latest` keeps its order and any entries another tab added, and
 * only the refreshed statuses and deletions are applied to it.
 */
export function mergeRefreshedNoticeQueue(latest, previous, refreshed) {
  const refreshedStatus = new Map(
    refreshed.map((article) => [article.id, article.status]),
  );
  const gone = new Set(
    previous
      .filter((article) => !refreshedStatus.has(article.id))
      .map((article) => article.id),
  );
  return (latest ?? [])
    .filter((article) => !gone.has(article.id))
    .map((article) => {
      const status = refreshedStatus.get(article.id);
      return status === undefined ? article : { ...article, status };
    });
}