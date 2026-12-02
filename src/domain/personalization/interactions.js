import { db } from "@/db/database.js";
import { reportError } from "@/lib/errors.js";
import { summarizeRows } from "./engagement.js";
import { buildProfileExport, parseProfileExport } from "./profile.js";

// Re-exported so callers need one import for both halves of the feature.
export { entryKey, summarizeRows } from "./engagement.js";

export async function recordInteraction({
  key,
  kind,
  at = Date.now(),
  dwellMs = null,
  host = null,
} = {}) {
  if (!key || !kind) return;
  try {
    await db.interactions.add({ key, kind, at, dwellMs, host });
  } catch (error) {
    // Tracking must never break reading.
    reportError(error, "interactions.record");
  }
}

// A local mute that Miniflux cannot express (a tag or an author). Feed mutes
// stay server-side in Miniflux and do not need a row here.
export async function recordSuppression({
  key,
  kind,
  ref = null,
  at = Date.now(),
} = {}) {
  if (!key || !kind) return;
  try {
    await db.suppressions.put({ key, kind, ref, at });
  } catch (error) {
    reportError(error, "interactions.suppression");
  }
}

export async function loadEngagement(keys) {
  const unique = [...new Set(keys.filter(Boolean))];
  if (!unique.length) return new Map();
  const rows = await db.interactions.where("key").anyOf(unique).toArray();
  return summarizeRows(rows);
}

export async function loadSuppressions() {
  const rows = await db.suppressions.toArray();
  return new Map(rows.map((row) => [row.key, row]));
}

// Passive history is only useful while it is recent; the ranking decays it
// anyway, so old rows are pure storage cost.
export function pruneInteractions({ olderThanMs, now = Date.now() } = {}) {
  const cutoff = olderThanMs ?? 30 * 24 * 60 * 60 * 1000;
  return db.interactions.where("at").below(now - cutoff).delete();
}

export async function exportProfile({ minifluxUrl = null } = {}) {
  const [interactions, suppressions] = await Promise.all([
    db.interactions.toArray(),
    db.suppressions.toArray(),
  ]);
  return buildProfileExport({ interactions, suppressions, minifluxUrl });
}

// Additive merge. A missing row in the file never deletes local history, and
// a row that is already stored is not written twice.
export async function importProfile(text) {
  const parsed = parseProfileExport(text);
  const stored = await db.interactions.toArray();
  const have = new Set(
    stored.map((row) => `${row.key}|${row.kind}|${row.at}`),
  );
  const fresh = parsed.interactions.filter(
    (row) => !have.has(`${row.key}|${row.kind}|${row.at}`),
  );
  if (fresh.length) await db.interactions.bulkAdd(fresh);

  let suppressionsAdded = 0;
  for (const row of parsed.suppressions) {
    const current = await db.suppressions.get(row.key);
    if (current && current.at >= row.at) continue;
    await db.suppressions.put(row);
    suppressionsAdded += 1;
  }

  return {
    interactionsAdded: fresh.length,
    suppressionsAdded,
    dropped: parsed.dropped,
  };
}
