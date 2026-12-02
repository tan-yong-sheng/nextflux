// The pending badge cannot tell whether unknown rows are genuinely new or
// older rows that were never displayed. With no known anchor, report zero
// rather than potentially counting the whole list as new.

/**
 * @param articles the rows the list now holds, pinned rows first
 * @param knownIds ids the reader has already seen
 * @param pinnedCount how many leading rows are pinned
 * @param atTop whether the reader is at the top of the list
 * @param previousCount how many rows the list held before
 * @returns the number of rows that arrived above the reader
 */
export function countPendingRows({
  articles,
  knownIds,
  pinnedCount = 0,
  atTop,
  previousCount,
}) {
  if (atTop || !previousCount) return 0;
  const firstKnownIndex = articles.findIndex(
    ({ id }, index) => index >= pinnedCount && knownIds.has(id),
  );
  if (firstKnownIndex < 0) return 0;
  return Math.max(firstKnownIndex - pinnedCount, 0);
}
