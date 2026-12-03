export function mapEntryToArticle(entry) {
  return {
    id: entry.id,
    feedId: entry.feed?.id ?? entry.feed_id,
    title: entry.title,
    author: entry.author,
    url: entry.url,
    content: entry.content,
    status: entry.status,
    starred: entry.starred ? 1 : 0,
    // Kept for the "For You" ranking: share_code marks an article the reader
    // deliberately shared, and tags are the feed's own topics.
    share_code: entry.share_code || null,
    tags: Array.isArray(entry.tags) ? entry.tags : [],
    published_at: entry.published_at,
    created_at: entry.created_at,
    reading_time: entry.reading_time,
    enclosures: entry.enclosures || [],
  };
}
