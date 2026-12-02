// Loads the list a notification link opens: the announced entries pinned on
// top, then the ordinary page with those entries removed from it, so no row
// appears twice. The repository calls are injected so the wiring - which ids
// are excluded and how large the prefix is - is testable without a database.

import { pinArticlesAtTop } from "./pinArticlesAtTop.js";

export async function loadNoticeArticlePage({
  noticeIds = [],
  feedIds = [],
  filter = "all",
  page,
  pageSize,
  sortDirection,
  sortField,
  readPinned,
  readPrefix,
}) {
  const pinned = noticeIds.length
    ? await readPinned(noticeIds, feedIds, filter)
    : [];
  // The pinned entries are excluded from the list itself, so the loaded
  // prefix plus one sentinel row is exact: no slack per pinned entry, and no
  // pinned row can reappear at its natural position on a later page.
  const prefix = await readPrefix({
    feedIds,
    filter,
    page: 1,
    pageSize: page * pageSize + 1,
    sortDirection,
    sortField,
    excludeIds: new Set(pinned.map(({ id }) => id)),
  });
  return {
    ...pinArticlesAtTop(prefix, pinned, { page, pageSize }),
    pinnedCount: pinned.length,
  };
}
