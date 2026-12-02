// Pure helpers for passive reader events. No Dexie import, so these stay
// testable under plain `node --test`.

// `key` identifies an article across devices: the article URL when Miniflux
// has one, otherwise a local `entry:<id>` fallback that only resolves on the
// server that issued the id.
export function entryKey(article) {
  if (!article) return null;
  if (article.url) return article.url;
  return article.id === null || article.id === undefined
    ? null
    : `entry:${article.id}`;
}

const emptyEngagement = () => ({
  openedAt: null,
  dwellMs: 0,
  impressions: 0,
  lastImpressionAt: 0,
  outbound: 0,
});

// Aggregates stored interaction rows into one summary per article key.
export function summarizeRows(rows) {
  const byKey = new Map();
  for (const row of rows) {
    const slot = byKey.get(row.key) ?? emptyEngagement();
    if (row.kind === "opened") {
      slot.openedAt = Math.max(slot.openedAt ?? 0, row.at);
    } else if (row.kind === "dwell") {
      slot.dwellMs += row.dwellMs ?? 0;
    } else if (row.kind === "impression") {
      slot.impressions += 1;
      slot.lastImpressionAt = Math.max(slot.lastImpressionAt, row.at);
    } else if (row.kind === "outbound") {
      slot.outbound += 1;
    }
    byKey.set(row.key, slot);
  }
  return byKey;
}
