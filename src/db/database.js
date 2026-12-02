import Dexie from "dexie";
import { reportError } from "@/lib/errors.js";

import { sessionAccount } from "@/stores/authStore.js";

export const db = new Dexie(
  sessionAccount.databaseName || "minifluxReader:anonymous",
);

window.addEventListener("nextflux:logout", () => db.close());

db.version(11).stores({
  articles:
    "id, feedId, status, starred, created_at, [status+feedId], [starred+feedId]",
  categories: "id, title",
  feeds: "id, url",
  feedIcons: "feedId",
});

db.version(12)
  .stores({
    articles:
      "id, feedId, status, starred, created_at, published_at, [status+feedId], [starred+feedId]",
    categories: "id, title",
    feeds: "id, url",
    feedIcons: "feedId",
  })
  .upgrade((transaction) =>
    transaction.table("articles").where("status").equals("removed").delete(),
  );

// Passive reader events and local mutes. Miniflux has no columns for these,
// so they live only here and leave the device through the profile export.
db.version(13).stores({
  articles:
    "id, feedId, status, starred, created_at, published_at, [status+feedId], [starred+feedId]",
  categories: "id, title",
  feeds: "id, url",
  feedIcons: "feedId",
  interactions: "++id, key, kind, at",
  suppressions: "key, kind, at",
});

db.open().catch((error) => {
  reportError(error, "database.open");
  if (error.name === "VersionError" || error.name === "UpgradeError") {
    return db.delete().then(() => window.location.reload());
  }
  return undefined;
});
