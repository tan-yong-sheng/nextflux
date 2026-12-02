export function getArticleBasePath(pathname) {
  return pathname.split("/article/")[0] || "/";
}

// 关闭文章后回到哪个页面。在设置深链接（/settings/...）下，设置路由本身就是
// 文章列表，但裸 /settings 会重新打开设置弹窗，所以退回普通列表 / 更好。
export function getArticleClosePath(pathname) {
  const basePath = getArticleBasePath(pathname);
  // React Router matches /settings case-insensitively, so compare lowered.
  return basePath.replace(/\/+$/, "").toLowerCase() === "/settings"
    ? "/"
    : basePath;
}

export function getAdjacentArticle(articles, activeArticleId, direction) {
  const index = articles.findIndex(({ id }) => id === activeArticleId);
  const targetIndex = direction === "previous" ? index - 1 : index + 1;
  return targetIndex >= 0 && targetIndex < articles.length
    ? articles[targetIndex]
    : null;
}

export function getArticleTransitionDirection(articles, fromId, toId) {
  const from = articles.findIndex(({ id }) => id === Number(fromId));
  const to = articles.findIndex(({ id }) => id === Number(toId));
  if (from < 0 || to < 0 || from === to) return null;
  return to > from ? 1 : -1;
}
