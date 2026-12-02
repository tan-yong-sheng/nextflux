import { atom } from "nanostores";
import { NOTICE_TITLE_LIMIT } from "../domain/notifications/newArticleNotice.js";

// Entries a background notification announced, newest first. They are read from
// the same list the notice links to and pinned above it, so the reader still
// lands on a list rather than on a single article that may not be cached yet.
// The link names at most the titles the notice showed, so a hand-made URL
// cannot pin an unbounded number of rows.
function parseNoticeIds(raw) {
  const ids = raw
    .split(",")
    .map((value) => Number.parseInt(value, 10))
    .filter((id) => Number.isSafeInteger(id) && id > 0);
  // One entry per id: a hand-made link may name the same entry twice, and a
  // duplicate would count as two pinned rows while showing one.
  const unique = [...new Set(ids)];
  return unique.slice(0, NOTICE_TITLE_LIMIT);
}

function sameIds(a, b) {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

// Reading the link at module load keeps the first list query from running
// unpinned and then again once the app applies it.
function noticeIdsFromLocation(location = globalThis.location) {
  try {
    const raw = new URL(location?.href ?? "").searchParams.get("notice");
    return raw === null ? [] : parseNoticeIds(raw);
  } catch {
    return [];
  }
}

export const noticeArticleIds = atom(noticeIdsFromLocation());

/**
 * Take the announced entries and the filter they were written against out of
 * the link, then drop both parameters: the pin belongs to the session the
 * notification started, not to the URL someone might share or reload.
 */
export function applyNoticeFromLocation(
  location = globalThis.location,
  history = globalThis.history,
) {
  let url;
  try {
    url = new URL(location?.href ?? "http://localhost/");
  } catch {
    return;
  }
  const raw = url.searchParams.get("notice");
  if (raw === null) return;
  const ids = parseNoticeIds(raw);
  if (ids.length > 0 && !sameIds(noticeArticleIds.get(), ids)) {
    noticeArticleIds.set(ids);
  }

  url.searchParams.delete("notice");
  url.searchParams.delete("filter");
  try {
    history?.replaceState?.(history.state, "", url);
  } catch {
    // A URL that cannot be rewritten is harmless: reading it twice sets the
    // same ids.
  }
}
