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
import { loadNoticeArticlePage } from "@/domain/articles/noticePage.js";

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
  return loadNoticeArticlePage({
    noticeIds,
    feedIds,
    filter,
    page,
    pageSize,
    sortDirection: settings.sortDirection,
    sortField: settings.sortField,
    readPinned: (ids, scopeFeedIds, scopeFilter) =>
      getArticlesByIds(ids, scopeFeedIds, scopeFilter),
    readPrefix: ({
      feedIds: scopeFeedIds,
      filter: scopeFilter,
      pageSize: prefixSize,
      sortDirection: direction,
      sortField: field,
      excludeIds,
    }) =>
      getArticlesByPage(
        scopeFeedIds,
        scopeFilter,
        1,
        prefixSize,
        direction,
        field,
        excludeIds,
      ),
  });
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
