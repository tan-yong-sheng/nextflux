// 设置深链接解析：从路径和查询串算出要打开的设置标签。
// 纯函数，便于在没有 React 运行时的测试里覆盖。

// 设置标签 id 白名单：深链接校验用（Settings.jsx 与 App.jsx 共用）
export const SETTINGS_TAB_IDS = [
  "general",
  "appearance",
  "readability",
  "ai",
  "backup",
  "shortcuts",
  "about",
];

/**
 * Decide which settings tab a URL asks for.
 *
 * - `/settings?tab=ai` asks for the ai tab.
 * - `/settings/article/5` is the article view under the settings modal: it
 *   carries no tab, so it must neither open the modal again nor reset the
 *   tab the reader already deep-linked to.
 * - `?settings=ai` on any other page asks for the ai tab.
 * - An unknown tab id falls back to general.
 *
 * Returns null when the URL asks for nothing.
 */
export function resolveSettingsDeepLink(pathname, search) {
  const params = new URLSearchParams(search || "");
  // React Router matches routes case-insensitively, so /Settings is the
  // settings route too; compare on the lowercased path.
  const path = (pathname || "").toLowerCase();
  const isSettingsPath = path === "/settings" || path.startsWith("/settings/");
  // `/settings/` is the root route with a trailing slash, not a nested page.
  const isNestedSettingsPath =
    isSettingsPath && path.replace(/\/+$/, "") !== "/settings";

  const requested = isSettingsPath
    ? (params.get("tab") ?? params.get("settings"))
    : params.get("settings");

  if (requested === null) {
    // /settings without a tab still opens the modal on General.
    if (isSettingsPath && !isNestedSettingsPath) return "general";
    return null;
  }

  return SETTINGS_TAB_IDS.includes(requested) ? requested : "general";
}
