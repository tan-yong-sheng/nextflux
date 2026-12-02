// A Miniflux `new_entries` webhook carries every entry found in one refresh.
// The notification only needs a count and a few titles; the service worker
// turns this into localized text.

import { scoreEntry } from "./profile.js";

export const NOTICE_TITLE_LIMIT = 3;
const TITLE_MAX_CHARS = 120;
// A notice announces unread articles, so a tap opens the unread list. The
// `notice` parameter names the entries it showed so the app can pin them to
// the top of that list, whatever order the list itself sorts them into. The
// URL is query-only: the service
// worker resolves it against the app's scope, which also keeps subpath
// deployments inside their own path. src/domain/notifications/
// newArticleNotice.js builds the same shape for the in-app notice.
export function noticeUrl(ids = []) {
  // The client pins at most NOTICE_TITLE_LIMIT entries
  // (src/stores/noticeArticlesStore.js), so a longer list is cut here too
  // rather than dropped silently on the other side.
  const announced = ids
    .map((id) => Number(id))
    .filter((id) => Number.isSafeInteger(id) && id > 0)
    .slice(0, NOTICE_TITLE_LIMIT);
  const params = new URLSearchParams({ filter: "unread" });
  if (announced.length > 0) params.set("notice", announced.join(","));
  return `?${params.toString()}`;
}

function cleanTitle(value) {
  if (typeof value !== "string") return "";
  const title = value.replace(/\s+/g, " ").trim();
  // Count and slice by code points so a cut never splits a surrogate pair.
  const chars = Array.from(title);
  return chars.length > TITLE_MAX_CHARS
    ? `${chars.slice(0, TITLE_MAX_CHARS - 1).join("")}…`
    : title;
}

export function buildNewEntriesNotice(
  payload,
  { maxTitles = NOTICE_TITLE_LIMIT, hiddenFeedIds = [], profile = null } = {},
) {
  if (!payload || payload.event_type !== "new_entries") return null;
  // Feeds the reader hid globally must stay silent, exactly like the in-app
  // notice does. The client sends the hidden feed ids with the subscription
  // because the webhook payload does not carry them. The filter is per entry:
  // a webhook's feed id is not guaranteed to match the entry's feed_id.
  const hidden = new Set(hiddenFeedIds.map((id) => Number(id)));
  const entries = Array.isArray(payload.entries) ? payload.entries : [];
  const unread = entries
    .filter(
      (entry) =>
        (!entry?.status || entry.status === "unread") &&
        !hidden.has(Number(entry?.feed_id)),
    )
    .map((entry) => ({ entry, score: scoreEntry(entry, profile) }))
    .filter(({ score }) => score > 0)
    // Best match first, so the titles the notification shows are the ones the
    // reader's own history points at.
    .sort((a, b) => b.score - a.score);
  if (unread.length === 0) return null;

  const titled = unread
    .map(({ entry }) => ({ id: entry.id, title: cleanTitle(entry.title) }))
    .filter(({ title }) => title);
  // The link can pin at most NOTICE_TITLE_LIMIT entries, so a notice never
  // shows more titles than a tap is able to pin.
  const limit = Math.min(
    Math.max(Math.trunc(Number(maxTitles)) || 0, 0),
    NOTICE_TITLE_LIMIT,
  );
  const shown = titled.slice(0, limit);
  const pinnedIds = shown.map(({ id }) => id);

  return {
    count: unread.length,
    titles: shown.map(({ title }) => title),
    url: noticeUrl(pinnedIds),
  };
}
