// Ranking for the "For You" list. Pure functions over locally stored
// articles and feeds — no network, no model, no persistence.
//
// Signals come from what the reader already did: articles they starred (their
// titles tell us what topics they care about) and articles they read (which
// feeds they keep up with).

const STOP_WORDS = new Set([
  "the", "and", "for", "that", "with", "this", "from", "you", "your", "are",
  "was", "how", "why", "what", "when", "who", "not", "but", "can", "will",
  "its", "it", "a", "an", "of", "to", "in", "on", "is", "as", "at", "by",
  "be", "we", "our", "new", "more", "has", "have", "had", "or", "if", "so",
]);

// CJK words are short (two or three characters), so the "longer than three
// letters" rule for Latin words would throw every Chinese title away.
const isCjk = (word) => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(word);

// Chinese and Japanese titles are written without spaces, so splitting on
// whitespace alone leaves the whole title as one token. Segment it into
// words instead, so topics can repeat across titles.
const CJK_SEGMENTER =
  typeof Intl !== "undefined" && Intl.Segmenter
    ? new Intl.Segmenter(undefined, { granularity: "word" })
    : null;

const segmentChunk = (chunk) => {
  if (!chunk || !isCjk(chunk)) return [chunk];
  if (!CJK_SEGMENTER) return [chunk];
  return [...CJK_SEGMENTER.segment(chunk)]
    .filter(({ isWordLike }) => isWordLike)
    .map(({ segment }) => segment);
};

// Scoring weights for the blended ranker. Each term is normalized to roughly
// 0..1 before weighting, so the weights are comparable across signals.
const WEIGHTS = {
  share: 3,
  open: 1.5,
  dwell: 1,
  media: 2,
  topic: 2,
  feed: 1.5,
  time: 0.5,
  skip: 1.5,
};

// One minute of visible reading counts as full dwell engagement.
const DWELL_FULL_MS = 60000;
const RECENCY_HALF_LIFE_DAYS = 14;
const MAX_REASONS = 3;

// MMR keeps the top of the list from being twenty articles about one topic.
const MMR_LAMBDA = 0.5;
const MMR_POOL = 150;

// Dexie stores published_at/created_at as Miniflux's RFC3339 strings; demo and
// migrated data may hold epoch ms. Normalize both to ms — Math.max on a
// string yields NaN.
export const toMs = (value) => {
  if (typeof value === "number") return value;
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
};

// Unicode-aware: an ASCII-only strip erases CJK and other non-Latin titles.
// Combining marks (\p{M}) stay attached so scripts like Devanagari, Bengali
// and Thai keep their vowel signs instead of collapsing to bare consonants.
export const tokenize = (text) =>
  (text || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, " ")
    .split(/\s+/)
    .flatMap((chunk) => segmentChunk(chunk))
    .filter((word) => word.length > 0 && !STOP_WORDS.has(word))
    .filter((word) => (isCjk(word) ? word.length > 1 : word.length > 3));

const publishedAt = (article) =>
  toMs(article.published_at) || toMs(article.created_at);

/**
 * Whether an article is a piece of media (podcast, video) rather than prose.
 * Enclosure MIME type is the reliable signal; progress implies media too.
 */
export function contentClass(article) {
  const hasMedia = (article.enclosures ?? []).some(
    (enclosure) =>
      /^(audio|video)\//i.test(enclosure.mime_type || "") ||
      Number(enclosure.media_progression) > 0,
  );
  return hasMedia ? "media" : "article";
}

// Discount a content class by how much of it the reader already consumes, so
// a format they rarely touch is not crowded out by the one they live in.
const classDiscount = (count) => 1 / Math.sqrt(1 + (count ?? 0));

const recencyDecay = (article, now) => {
  const at = publishedAt(article);
  if (!at) return 0;
  const ageDays = Math.max(0, (now - at) / 86400000);
  return Math.pow(0.5, ageDays / RECENCY_HALF_LIFE_DAYS);
};

const topicAffinity = (article, topicCounts, maxTopicCount) => {
  if (!maxTopicCount) return 0;
  let sum = 0;
  for (const word of new Set(tokenize(article.title))) {
    const count = topicCounts.get(word);
    if (count) sum += count;
  }
  // Several topic words can match on one title, so the raw sum can pass 1.
  // The score feeds a fixed weight, which assumes a 0..1 affinity.
  return Math.min(1, sum / maxTopicCount);
};

const feedAffinity = (article, feedReadCounts, maxFeedReads) => {
  if (!maxFeedReads) return 0;
  const reads = feedReadCounts.get(article.feedId);
  return reads ? reads / maxFeedReads : 0;
};

// An article seen in the list and never opened afterwards is a skip. An
// article opened after its last impression is not.
const isSkipped = (engagement) => {
  if (!engagement || !engagement.impressions) return false;
  if (engagement.openedAt == null) return true;
  return engagement.openedAt < engagement.lastImpressionAt;
};

// Local mutes. Feed mutes stay in Miniflux; these cover what it cannot
// express: a tag or an author the reader does not want in For You.
export function suppressionKeys(article) {
  if (!article) return [];
  const keys = [];
  if (article.author) keys.push(`author:${article.author}`);
  for (const tag of article.tags ?? []) {
    if (tag) keys.push(`tag:${tag}`);
  }
  return keys;
}

export function isSuppressed(article, suppressions) {
  if (!suppressions?.size) return false;
  return suppressionKeys(article).some((key) => suppressions.has(key));
}

const jaccard = (a, b) => {
  if (!a.size || !b.size) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection += 1;
  return intersection / (a.size + b.size - intersection);
};

/**
 * Summarize what the reader is into.
 *
 * @param {{articles?: Array, now?: number}} input
 */
export function buildSignals({ articles = [] } = {}) {
  const topicCounts = new Map();
  const feedReadCounts = new Map();
  const classCounts = new Map();
  let starredCount = 0;

  for (const article of articles) {
    if (article.status === "removed") continue;
    const contentClassName = contentClass(article);
    classCounts.set(
      contentClassName,
      (classCounts.get(contentClassName) ?? 0) + 1,
    );
    // A starred article is usually also read, so it counts for both signals.
    if (article.status === "read") {
      feedReadCounts.set(
        article.feedId,
        (feedReadCounts.get(article.feedId) || 0) + 1,
      );
    }
    if (article.starred === 1) {
      starredCount += 1;
      // One long title can repeat a word; counting titles instead of
      // occurrences keeps a single star from manufacturing a topic.
      for (const word of new Set(tokenize(article.title))) {
        topicCounts.set(word, (topicCounts.get(word) || 0) + 1);
      }
    }
  }

  // A word seen in a single starred title ("mode", "explained") is noise, not
  // a topic. Require it to repeat across starred titles — unless the reader
  // starred so little that repetition is impossible.
  if (starredCount > 1) {
    for (const [word, count] of topicCounts) {
      if (count < 2) topicCounts.delete(word);
    }
  }

  const maxFeedReads = feedReadCounts.size
    ? Math.max(...feedReadCounts.values())
    : 0;
  const maxTopicCount = topicCounts.size
    ? Math.max(...topicCounts.values())
    : 0;

  return {
    topicCounts,
    feedReadCounts,
    maxFeedReads,
    maxTopicCount,
    classCounts,
    starredCount,
    // With nothing starred and nothing read there is no signal at all, so the
    // ranking falls back to recency instead of showing an empty list.
    hasSignal: starredCount > 0 || maxFeedReads > 0,
  };
}

/**
 * Rank unread articles for the "For You" list.
 *
 * Every term is normalized to roughly 0..1 before weighting, so the weights
 * stay comparable as the reader's history grows. `engagement` is the passive
 * record from IndexedDB, keyed by article URL; `feedStates` carries the two
 * Miniflux mute levels so a muted feed never reaches the list.
 *
 * @param {object} input
 * @returns {Array<{article: object, score: number, reasons: Array}>}
 */
export function rankForYou({
  articles = [],
  signals,
  engagement = new Map(),
  feedStates = new Map(),
  suppressions = new Map(),
  limit = 50,
  now = Date.now(),
} = {}) {
  if (!signals) return [];
  const {
    topicCounts,
    feedReadCounts,
    maxFeedReads,
    maxTopicCount,
    classCounts,
  } = signals;

  const scored = [];
  for (const article of articles) {
    if (article.status !== "unread" || article.starred === 1) continue;

    const state = feedStates.get(article.feedId);
    // sourceFactor = 0 for a muted feed: the article is not a candidate.
    if (state?.hideGlobally || state?.disabled) continue;
    if (isSuppressed(article, suppressions)) continue;

    const cls = contentClass(article);
    const discount = classDiscount(classCounts?.get(cls));

    const key =
      article.url ||
      (article.id === null || article.id === undefined
        ? null
        : `entry:${article.id}`);
    const passive = key ? engagement.get(key) : undefined;
    const opened = passive?.openedAt != null ? 1 : 0;
    const dwell = Math.min((passive?.dwellMs ?? 0) / DWELL_FULL_MS, 1);
    const shared = article.share_code ? 1 : 0;
    const media = mediaFraction(article);
    const topic = topicAffinity(article, topicCounts, maxTopicCount);
    const feed = feedAffinity(article, feedReadCounts, maxFeedReads);
    const time = recencyDecay(article, now);
    const skip = isSkipped(passive) ? 1 : 0;

    const raw =
      WEIGHTS.share * shared +
      WEIGHTS.open * opened +
      WEIGHTS.dwell * dwell +
      WEIGHTS.media * media +
      WEIGHTS.topic * topic +
      WEIGHTS.feed * feed +
      WEIGHTS.time * time -
      WEIGHTS.skip * skip;

    const score = raw * discount;

    const reasons = [];
    if (topic > 0) {
      const hits = [...new Set(tokenize(article.title))]
        .filter((word) => topicCounts.has(word))
        .sort((a, b) => topicCounts.get(b) - topicCounts.get(a))
        .slice(0, MAX_REASONS);
      for (const term of hits) reasons.push({ type: "topic", term });
    }
    if (feed > 0 && reasons.length < MAX_REASONS) {
      reasons.push({ type: "feed", feedId: article.feedId });
    }

    scored.push({
      article,
      score,
      reasons,
      publishedAt: publishedAt(article),
      tokens: new Set(tokenize(article.title)),
    });
  }

  return mmrOrder(scored, limit);
}

// Maximal marginal relevance: greedily pick the highest-value candidate that
// is least similar to what is already selected, so one topic cannot fill the
// whole list. Similarity is title-token Jaccard overlap.
function mmrOrder(scored, limit) {
  const pool = [...scored]
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.publishedAt - a.publishedAt ||
        b.article.id - a.article.id,
    )
    .slice(0, MMR_POOL);

  const selected = [];
  const remaining = [...pool];
  while (selected.length < limit && remaining.length) {
    let bestIndex = 0;
    let bestValue = -Infinity;
    for (let i = 0; i < remaining.length; i += 1) {
      const candidate = remaining[i];
      let redundancy = 0;
      for (const item of selected) {
        const similarity = jaccard(candidate.tokens, item.tokens);
        if (similarity > redundancy) redundancy = similarity;
      }
      // Redundancy is an additive penalty: multiplying a negative (skipped)
      // score would make overlapping articles more attractive, not less.
      const value = candidate.score - MMR_LAMBDA * redundancy;
      if (value > bestValue) {
        bestValue = value;
        bestIndex = i;
      }
    }
    selected.push(remaining.splice(bestIndex, 1)[0]);
  }

  return selected.map((item) => {
    delete item.tokens;
    return item;
  });
}

// --- For You gate and media progress ---

// Below this many independent signals the profile is one data point repeated,
// so the list falls back to plain chronological order instead of ranking.
export const FOR_YOU_SIGNAL_THRESHOLD = 5;

const MEDIA_COMPLETE_FRACTION = 0.9;

/**
 * How much of an article's media the reader got through, as a 0..1 fraction.
 * `reading_time` is minutes for podcasts and video and a word-count estimate
 * for articles, so it only works as a denominator where media exists.
 */
export function mediaFraction(article) {
  const progress = Math.max(
    0,
    ...(article.enclosures ?? []).map(
      (enclosure) => Number(enclosure.media_progression) || 0,
    ),
  );
  const durationSeconds = (Number(article.reading_time) || 0) * 60;
  if (durationSeconds <= 0) return progress > 0 ? 1 : 0;
  return Math.min(1, progress / durationSeconds);
}

/**
 * Count the independent signals behind the For You gate. Each signal is
 * something the reader did on purpose or passively consumed: a star, a share,
 * a finished piece of media, or an opened article.
 */
export function countSignals({ articles = [], openedCount = 0 } = {}) {
  let starred = 0;
  let shared = 0;
  let mediaCompleted = 0;
  for (const article of articles) {
    if (article.starred === 1) starred += 1;
    if (article.share_code) shared += 1;
    if (mediaFraction(article) >= MEDIA_COMPLETE_FRACTION) mediaCompleted += 1;
  }
  const signalCount = starred + shared + mediaCompleted + openedCount;
  return { starred, shared, mediaCompleted, opened: openedCount, signalCount };
}

export function hasEnoughSignal(
  signalCount,
  threshold = FOR_YOU_SIGNAL_THRESHOLD,
) {
  return signalCount >= threshold;
}

/**
 * Unranked fallback for readers below the signal threshold: newest unread
 * first, in the same item shape `rankForYou` returns so the list can merge
 * and sort them without a second code path.
 */
export function rankChronological({ articles = [], limit = 50 } = {}) {
  return articles
    .filter((article) => article.status === "unread" && article.starred !== 1)
    .map((article) => ({
      article,
      score: 0,
      reasons: [],
      publishedAt: publishedAt(article),
    }))
    .sort(
      (a, b) =>
        b.publishedAt - a.publishedAt || b.article.id - a.article.id,
    )
    .slice(0, limit);
}
