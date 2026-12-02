import { atom } from "nanostores";

// Entries a background notification announced, newest first. They are read from
// the same list the notice links to and pinned above it, so the reader still
// lands on a list rather than on a single article that may not be cached yet.
export const noticeArticleIds = atom([]);

/**
 * Take the announced entries out of the link, then drop the parameter: the pin
 * belongs to the session the notification started, not to the URL someone might
 * share or reload.
 */
export function applyNoticeFromLocation(location = globalThis.location, history = globalThis.history) {
  let url;
  try {
    url = new URL(location?.href ?? "http://localhost/");
  } catch {
    return;
  }
  const raw = url.searchParams.get("notice");
  if (raw === null) return;
  const ids = raw
    .split(",")
    .map((value) => Number.parseInt(value, 10))
    .filter((id) => Number.isSafeInteger(id) && id > 0);
  if (ids.length > 0) noticeArticleIds.set(ids);

  url.searchParams.delete("notice");
  try {
    history?.replaceState?.(history.state, "", url);
  } catch {
    // A URL that cannot be rewritten is harmless: reading it twice sets the
    // same ids.
  }
}