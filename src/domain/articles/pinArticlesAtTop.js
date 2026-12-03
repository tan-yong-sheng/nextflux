// A notification lists the entries it announced. Tapping it shows that list,
// but the announced entries only sit at the top when they are also the newest
// by the reader's sort field - a feed that publishes late breaks that. Pinning
// keeps the notice's promise without a second copy of the list.

/**
 * Put the announced articles first, in the notice's order.
 *
 * `prefix` is the loaded window of the sorted list with the pinned entries
 * already excluded by the query, one row longer than the page so `isMore` can
 * tell whether the reader can load more. The pinned entries are extra rows:
 * the page below them stays full, and no entry can appear twice.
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
  const window = prefix.slice(rows - pageSize, rows);
  return {
    articles: uniquePinned.length
      ? [...uniquePinned, ...window]
      : window,
    isMore: prefix.length > rows,
    // How many rows lead the list: the pinned ones, deduplicated. The pill
    // below the list needs this count to tell pinned rows from new ones.
    pinnedCount: uniquePinned.length,
  };
}
