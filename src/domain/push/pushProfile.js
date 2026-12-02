import { db } from "@/db/database.js";
import { buildSignals } from "@/domain/personalization/personalization.js";

// The push backend cannot read IndexedDB, so the device ships a small derived
// profile with its subscription: the sources it muted and the topics its
// starred titles point at. Both are lists of plain strings, capped so a long
// history cannot bloat every subscription record.

const MAX_MUTES = 100;
const MAX_TOPICS = 40;

export async function buildPushProfile() {
  const [suppressions, articles] = await Promise.all([
    db.suppressions.toArray(),
    db.articles.toArray(),
  ]);

  const mutedAuthors = [];
  const mutedTags = [];
  for (const row of suppressions) {
    if (row.kind === "author" && row.ref) mutedAuthors.push(String(row.ref));
    if (row.kind === "tag" && row.ref) mutedTags.push(String(row.ref));
  }

  const history = articles.filter(
    (article) => article.starred === 1 || article.status === "read",
  );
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
