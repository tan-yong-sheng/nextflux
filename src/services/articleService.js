import {
  updateArticleFields,
  updateArticleStatuses,
  getArticlesByPage,
  getArticlesByIds,
  getFeeds,
  getStarredCount,
  getUnreadCount,
} from "@/db/storage.js";
import { updateEntries } from "@/api/resources/entries.js";
import { getArticleFeedIds } from "@/domain/articles/articleScope.js";
import { pinArticlesAtTop } from "@/domain/articles/pinArticlesAtTop.js";

const remoteUpdate = (operation) =>
  navigator.onLine ? operation() : Promise.resolve();

export async function loadArticlePage({
  sourceId,
  type,
  page,
  pageSize,
  filter,
  settings,
  noticeIds = [],
}) {
  const storedFeeds = await getFeeds();
  const feedIds = getArticleFeedIds(storedFeeds, {
    type,
    id: sourceId,
    showHiddenFeeds: settings.showHiddenFeeds,
  });

  // Entries a notification announced are pinned above the list they belong to.
  const pinned = noticeIds.length
    ? await getArticlesByIds(noticeIds, feedIds, filter)
    : [];
  // The pinned entries are excluded from the list itself, so the loaded prefix
  // plus one sentinel row is exact: no slack per pinned entry, and no pinned
  // row can reappear at its natural position on a later page.
  const prefix = await getArticlesByPage(
    feedIds,
    filter,
    1,
    page * pageSize + 1,
    settings.sortDirection,
    settings.sortField,
    new Set(pinned.map(({ id }) => id)),
  );
  return pinArticlesAtTop(prefix, pinned, { page, pageSize });
}

export async function persistArticleStatus(article, status) {
  await remoteUpdate(() => updateEntries([article.id], { status }));
  await updateArticleFields(article.id, { status });
  return getUnreadCount(article.feedId);
}

export async function persistArticleStarred(article, starred) {
  await remoteUpdate(() =>
    updateEntries([article.id], { starred: starred === 1 }),
  );
  await updateArticleFields(article.id, { starred });
  return getStarredCount(article.feedId);
}

export async function persistArticlesAsRead(articles) {
  const ids = articles.map(({ id }) => id);
  await remoteUpdate(() => updateEntries(ids, { status: "read" }));
  await updateArticleStatuses(ids, "read");
}
