// The derived For You profile a device sends with its push subscription.
// The worker cannot read the reader's IndexedDB, so the device ships the
// outcome of its local ranking inputs: sources it muted and the topics its
// history points at.

const MAX_MUTES = 100;
const MAX_TOPICS = 40;
const MAX_TERM_CHARS = 40;

function stringList(value, cap, maxChars) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const seen = new Set();
  for (const item of value) {
    if (typeof item !== "string") continue;
    // Overlong terms are dropped, not truncated: a 40-character prefix of a
    // 41-character mute would never equal the webhook value it should block.
    const text = item.trim();
    if (!text || text.length > maxChars || seen.has(text)) continue;
    seen.add(text);
    out.push(text);
    if (out.length >= cap) break;
  }
  return out;
}

// Anything malformed degrades to "no profile", which keeps the historical
// behaviour of notifying about every unread entry.
export function normalizeProfile(value) {
  if (!value || typeof value !== "object") return null;
  const mutedAuthors = stringList(value.mutedAuthors, MAX_MUTES, MAX_TERM_CHARS);
  const mutedTags = stringList(value.mutedTags, MAX_MUTES, MAX_TERM_CHARS);
  const topics = stringList(value.topics, MAX_TOPICS, MAX_TERM_CHARS);
  if (!mutedAuthors.length && !mutedTags.length && !topics.length) return null;
  return { mutedAuthors, mutedTags, topics };
}

function matchesMuted(entry, key, values) {
  const own = entry?.[key];
  if (typeof own !== "string" || !own) return false;
  const wanted = own.trim().toLowerCase();
  return values.some((value) => value.toLowerCase() === wanted);
}

const CJK_PATTERN =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

// The client finds topics with Intl.Segmenter, which splits a Chinese or
// Japanese title into words. This worker cannot reproduce that segmentation
// (it has no locale data and ICU versions differ), so a CJK topic is matched
// as a substring: "数据库" contains the client's "数据". Latin topics stay
// whole-word so "art" does not match "article".
function topicMatches(title, topic) {
  const wanted = topic.toLowerCase();
  if (!wanted) return false;
  const lower = String(title || "").toLowerCase();
  if (CJK_PATTERN.test(wanted)) return lower.includes(wanted);
  const escaped = wanted.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}([^\\p{L}\\p{N}]|$)`, "u").test(
    lower,
  );
}

/**
 * Score one webhook entry against the device's profile. Zero means "not worth
 * a notification"; a positive score is the number of profile topics the title
 * mentions, which orders the titles the notice shows.
 */
export function scoreEntry(entry, profile) {
  if (!profile) return 1;
  if (matchesMuted(entry, "author", profile.mutedAuthors)) return 0;
  const tags = Array.isArray(entry?.tags) ? entry.tags : [];
  const mutedTags = new Set(profile.mutedTags.map((tag) => tag.toLowerCase()));
  if (tags.some((tag) => typeof tag === "string" && mutedTags.has(tag.trim().toLowerCase()))) {
    return 0;
  }
  if (!profile.topics.length) return 1;
  let score = 0;
  for (const topic of profile.topics) {
    if (topicMatches(entry?.title, topic)) score += 1;
  }
  return score;
}
