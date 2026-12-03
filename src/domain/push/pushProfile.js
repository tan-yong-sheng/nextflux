import { db } from "@/db/database.js";
import { buildSignals } from "@/domain/personalization/personalization.js";

// The push backend cannot read IndexedDB, so the device ships a small derived
// profile with its subscription: the sources it muted and the topics its
// starred titles point at. Both are lists of plain strings, capped so a long
// history cannot bloat every subscription record.

const MAX_MUTES = 100;
const MAX_TOPICS = 40;
// The worker drops any term longer than this, so a term that would be dropped
// must not spend one of the capped slots and push a valid term out of the list.
const MAX_TERM_CHARS = 200;

// Mutes are capped, so the cap has to keep the newest ones: sorting by key
// would drop a mute the reader set a minute ago because of its spelling.
const newestRefs = (rows, kind) =>
  rows
    .filter(
      (row) =>
        row.kind === kind &&
        typeof row.ref === "string" &&
        row.ref.trim().length > 0 &&
        row.ref.length <= MAX_TERM_CHARS,
    )
    .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
    .map((row) => String(row.ref));

export async function buildPushProfile() {
  // Only starred titles feed the topic counts, and that subset is indexed:
  // loading the whole table here would read every unread body too.
  const [suppressions, starred] = await Promise.all([
    db.suppressions.toArray(),
    db.articles.where("starred").equals(1).toArray(),
  ]);

  const mutedAuthors = newestRefs(suppressions, "author");
  const mutedTags = newestRefs(suppressions, "tag");

  const seen = new Set();
  const history = [];
  for (const article of starred) {
    if (seen.has(article.id)) continue;
    seen.add(article.id);
    history.push(article);
  }
  const { topicCounts } = buildSignals({ articles: history });
  const topics = [...topicCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_TOPICS)
    .map(([word]) => word);

  return {
    mutedAuthors: mutedAuthors.slice(0, MAX_MUTES),
    mutedTags: mutedTags.slice(0, MAX_MUTES),
    topics,
  };
}

// The payload shape the worker validates; one definition keeps both sides in
// step.
export function pushProfilePayload(profile) {
  return {
    mutedAuthors: profile?.mutedAuthors ?? [],
    mutedTags: profile?.mutedTags ?? [],
    topics: profile?.topics ?? [],
  };
}
