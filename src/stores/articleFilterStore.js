import { atom } from "nanostores";
import { settingsState } from "./settingsStore.js";

const FILTERS = ["unread", "all", "starred"];

// A notification link names the filter it was written against. Reading it at
// module load keeps the first list query from rendering the default filter and
// then reloading on the unread one.
function filterFromLocation(location = globalThis.location) {
  try {
    const value = new URL(location?.href ?? "").searchParams.get("filter");
    return FILTERS.includes(value) ? value : null;
  } catch {
    return null;
  }
}

// Apply the default once per page load, then preserve the user's selection across routes.
export const filter = atom(
  filterFromLocation() ??
    (settingsState.get().showUnreadByDefault ? "unread" : "all"),
);
