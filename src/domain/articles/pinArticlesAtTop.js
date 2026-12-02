// A notification lists the entries it announced. Tapping it shows that list,
// but the announced entries only sit at the top when they are also the newest
// by the reader's sort field - a feed that publishes late breaks that. Pinning
// keeps the notice's promise without a second copy of the list.

/**
 * Put the announced articles first, in the notice's order, and keep the loaded
 * page the same length by dropping them from where they would have appeared.
 * The pinned entries are extra rows: the page below them stays full.
 *
 * @param prefix the loaded prefix of the sorted list, one row longer than the
 *   page so `isMore` can tell whether the reader can load more
 * @param pinned the announced articles that still match the current scope
 * @param page 1-based page number the prefix is sliced for
 * @param pageSize rows per page
 */
export function pinArticlesAtTop(prefix, pinned, { page, pageSize }) {
  const seen = new Set();
  const uniquePinned = pinned.filter(
    ({ id }) => !seen.has(id) && seen.add(id),
  );
  const rows = page * pageSize;
  if (uniquePinned.length === 0) {
    return { articles: prefix.slice(rows - pageSize, rows), isMore: prefix.length > rows };
  }
  const pinnedIds = new Set(uniquePinned.map(({ id }) => id));
  const rest = prefix.filter(({ id }) => !pinnedIds.has(id));
  return {
    articles: [...uniquePinned, ...rest.slice(rows - pageSize, rows)],
    // The prefix carried one row per pinned article as slack, so an unspent
    // row here means the list holds more than this page shows.
    isMore: rest.length > rows,
  };
}