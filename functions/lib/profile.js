// The derived For You profile a device sends with its push subscription.
// The worker cannot read the reader's IndexedDB, so the device ships the
// outcome of its local ranking inputs: sources it muted and the topics its
// history points at.

const MAX_MUTES = 100;
const MAX_TOPICS = 40;
// Long enough for any real author or tag name; the bound exists so one write
// cannot fill the subscription record with megabytes of text.
const MAX_TERM_CHARS = 200;

function stringList(value, cap, maxChars) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const seen = new Set();
  for (const item of value) {
    if (typeof item !== "string") continue;
    // Overlong terms are dropped, not truncated: a prefix of a long mute would
    // never equal the webhook value it should block.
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
// as a substring: "数据库" contains the client's "数据".
const CJK_CLASS =
  "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}";

// A Latin word ends at punctuation, at a space and at a CJK character: the
// client segments "人工智能ai研究" into words, so "ai" is a whole word there
// even though Han characters are letters too. Combining marks belong to the
// letter they sit on, so "cafe" must not match a decomposed "café".
const SEPARATOR = `(?:[^\\p{L}\\p{N}\\p{M}]|[${CJK_CLASS}])`;

const topicPatterns = new Map();
const MAX_CACHED_PATTERNS = 256;

function latinTopicPattern(wanted) {
  const cached = topicPatterns.get(wanted);
  if (cached) return cached;
  const escaped = wanted.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`(?:^|${SEPARATOR})${escaped}(?:${SEPARATOR}|$)`, "u");
  // Topics come from a capped profile, but a worker lives for many requests,
  // so the cache is bounded rather than trusted to stay small.
  if (topicPatterns.size >= MAX_CACHED_PATTERNS) topicPatterns.clear();
  topicPatterns.set(wanted, pattern);
  return pattern;
}

function topicMatches(lowerTitle, wanted) {
  if (!wanted) return false;
  if (CJK_PATTERN.test(wanted)) return lowerTitle.includes(wanted);
  return latinTopicPattern(wanted).test(lowerTitle);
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
  // One normalise-and-lowercase pass per entry, not one per topic. NFC makes an
  // accented word match whichever way the feed encoded it.
  const lowerTitle = String(entry?.title || "").normalize("NFC").toLowerCase();
  let score = 0;
  for (const topic of profile.topics) {
    if (topicMatches(lowerTitle, topic.normalize("NFC").toLowerCase())) {
      score += 1;
    }
  }
  return score;
}
