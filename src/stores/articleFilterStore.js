import { atom } from "nanostores";
import { settingsState } from "./settingsStore.js";

const FILTERS = ["unread", "all", "starred"];

// Apply the default once per page load, then preserve the user's selection across routes.
export const filter = atom(
  settingsState.get().showUnreadByDefault ? "unread" : "all",
);

// A notification link names the filter it was written against, so the tapped
// list opens the way the notice described itself. Only a full page load - what
// a notification tap does - reaches here; in-app navigation keeps the reader's
// own selection.
export function applyFilterFromLocation(location = globalThis.location) {
  const search = new URL(location?.href ?? "http://localhost/").searchParams;
  const value = search.get("filter");
  if (!FILTERS.includes(value) || filter.get() === value) return;
  filter.set(value);
}
