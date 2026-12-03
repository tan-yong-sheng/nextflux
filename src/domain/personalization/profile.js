// The recommendation profile is what a reader cannot get back from Miniflux:
// passive events (opened, dwell, impression, outbound click) and local mutes.
// Stars and shares are server-side already, so they are exported as context
// but never imported.
//
// Every row is keyed by article or feed URL. Miniflux entry ids are local to
// one server, so an id-keyed file silently merges unrelated articles when it
// crosses servers.

export const PROFILE_FORMAT = "nextflux-recommendation";
export const PROFILE_VERSION = 1;
export const MAX_PROFILE_BYTES = 5 * 1024 * 1024;

// Date accepts +-8.64e15 ms; anything wider throws on toISOString(), so a
// row that far out is not a date this profile can carry.
const MAX_TIME = 8.64e15;

const toIso = (at) => {
  if (at === null || at === undefined) return null;
  const ms = at instanceof Date ? at.getTime() : Number(at);
  return Number.isFinite(ms) && Math.abs(ms) <= MAX_TIME
    ? new Date(ms).toISOString()
    : null;
};

const toMs = (value) => {
  const ms = typeof value === "number" ? value : Date.parse(value);
  return Number.isFinite(ms) && Math.abs(ms) <= MAX_TIME ? ms : null;
};

export function buildProfileExport({
  interactions = [],
  suppressions = [],
  starred = [],
  shared = [],
  minifluxUrl = null,
  now = Date.now(),
} = {}) {
  return {
    format: PROFILE_FORMAT,
    version: PROFILE_VERSION,
    exportedAt: toIso(now),
    minifluxUrl,
    signals: {
      starred: [...starred],
      shared: [...shared],
    },
    // An "entry:<id>" key is a Miniflux id that means nothing on another
    // server, so it never leaves the device.
    interactions: interactions
      .filter((row) => !String(row.key).startsWith("entry:"))
      .map((row) => ({
        url: row.key,
        kind: row.kind,
        at: toIso(row.at),
        ...(row.dwellMs ? { dwellMs: row.dwellMs } : {}),
      })),
    suppressions: suppressions.map((row) => ({
      key: row.key,
      kind: row.kind,
      at: toIso(row.at),
      ...(row.ref ? { ref: row.ref } : {}),
    })),
  };
}

// Merging is additive: a row that the file does not mention is kept, and a row
// that already exists is not duplicated. Two events of the same kind at the
// same millisecond are the same event.
export function dedupeRows(rows) {
  const seen = new Set();
  const kept = [];
  for (const row of rows) {
    const id = `${row.key}|${row.kind}|${row.at}`;
    if (seen.has(id)) continue;
    seen.add(id);
    kept.push(row);
  }
  return kept;
}

export function parseProfileExport(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("invalidProfile");
  }
  if (!data || data.format !== PROFILE_FORMAT) {
    throw new Error("notAProfile");
  }
  const version = data.version;
  if (!Number.isInteger(version) || version < 1 || version > PROFILE_VERSION) {
    throw new Error("unsupportedVersion");
  }

  let dropped = 0;
  const interactions = [];
  for (const row of Array.isArray(data.interactions) ? data.interactions : []) {
    const key = typeof row?.url === "string" ? row.url.trim() : "";
    const at = toMs(row?.at);
    if (!key || !row?.kind || at === null || key.startsWith("entry:")) {
      dropped += 1;
      continue;
    }
    interactions.push({
      key,
      kind: String(row.kind),
      at,
      dwellMs:
        Number.isFinite(row.dwellMs) && row.dwellMs >= 0 ? row.dwellMs : null,
    });
  }

  const suppressions = [];
  for (const row of Array.isArray(data.suppressions) ? data.suppressions : []) {
    const key = typeof row?.key === "string" ? row.key.trim() : "";
    const at = toMs(row?.at);
    if (!key || !row?.kind || at === null) {
      dropped += 1;
      continue;
    }
    suppressions.push({
      key,
      kind: String(row.kind),
      at,
      ref: typeof row.ref === "string" ? row.ref : null,
    });
  }

  return {
    interactions: dedupeRows(interactions),
    suppressions,
    dropped,
    exportedAt: data.exportedAt ?? null,
    minifluxUrl: data.minifluxUrl ?? null,
  };
}
