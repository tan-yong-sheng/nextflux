// Asset revisions make this worker change with each application release.
// This is version metadata only: no requests or responses are cached.
self.__NEXTFLUX_BUILD = self.__WB_MANIFEST;

// Keep the existing update prompt; activate early only after user acceptance.
self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});

// A push keeps working while the tab is hidden or closed and always becomes
// a system notification.
self.addEventListener("push", (event) => {
  const notice = readPushNotice(event.data);
  if (notice) event.waitUntil(showPushNotice(notice));
});

// Tapping a notification lands on the page the payload names. An app window
// that is already open is navigated there: focusing alone would leave the
// reader on whatever page happened to be showing.
self.addEventListener("notificationclick", (event) => {
  event.notification?.close?.();
  event.waitUntil(openNotificationTarget(event.notification?.data));
});

async function openNotificationTarget(data) {
  const scope = self.registration.scope;
  const scopeUrl = new URL(scope);
  const windows = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  const existing = windows.find((client) => isWithinScope(client.url, scopeUrl));
  // A test push proves delivery only: it never navigates an open window.
  if (data?.test === true) {
    if (existing) return focusOrOpen(existing, scopeUrl.href);
    return self.clients.openWindow(scopeUrl.href);
  }
  const target = notificationTarget(data?.url, scopeUrl);
  if (!existing) return self.clients.openWindow(target);
  if (!needsNavigation(existing.url, target)) return focusOrOpen(existing, target);
  try {
    const navigated = await existing.navigate(target);
    // A navigation that resolved to no window did not commit, so the old page
    // is still showing: open the target instead of focusing it.
    if (!navigated) return self.clients.openWindow(target);
    return await focusOrOpen(navigated, target);
  } catch {
    // A window that refuses navigation - an uncontrolled WebAPK, a closing
    // tab - still gets the reader to the announced page in a new window.
    return self.clients.openWindow(target);
  }
}

// Focusing a window the reader closed between matchAll and the click rejects;
// the tap still has to land somewhere.
function focusOrOpen(client, target) {
  return Promise.resolve()
    .then(() => client.focus())
    .catch(() => self.clients.openWindow(target));
}

// A window belongs to this app only inside the registration scope. A bare
// prefix check would claim a sibling path such as /app2/ for a scope of /app.
function isWithinScope(url, scopeUrl) {
  try {
    const candidate = new URL(url);
    if (candidate.origin !== scopeUrl.origin) return false;
    const base = scopeUrl.pathname.endsWith("/")
      ? scopeUrl.pathname
      : `${scopeUrl.pathname}/`;
    return (
      candidate.pathname === scopeUrl.pathname ||
      candidate.pathname.startsWith(base)
    );
  } catch {
    return false;
  }
}

// The app reads the `notice` pin from the link and strips it, so an open
// window cannot pick up a new pin from the URL it already sits on. The
// current address is compared without its one-use `notice` and `filter`
// parameters, while the target keeps the notice it names: a link that names
// entries therefore always loads, and a pin-less link only navigates when the
// window is somewhere else.
function needsNavigation(clientUrl, target) {
  try {
    const current = new URL(clientUrl);
    const next = new URL(target);
    current.searchParams.delete("notice");
    current.searchParams.delete("filter");
    next.searchParams.delete("filter");
    return current.href !== next.href;
  } catch {
    // An address the browser cannot parse is not the page the reader is on.
    return true;
  }
}

// A notification payload is data, not a destination: only a URL inside this
// worker's scope may be opened, anything else falls back to the app root.
function notificationTarget(url, scopeUrl) {
  let target = null;
  try {
    target = new URL(url || scopeUrl.href, scopeUrl);
  } catch {
    // An unparsable URL falls through to the scope root below.
  }
  return target && isWithinScope(target.href, scopeUrl)
    ? target.href
    : scopeUrl.href;
}

self.addEventListener("activate", (event) => {
  // Remove the offline shell created by earlier Nextflux releases. Limit the
  // cleanup to Workbox precaches belonging to this worker's exact scope.
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter(
              (name) =>
                name.startsWith("workbox-precache-") &&
                name.endsWith(self.registration.scope),
            )
            .map((name) => caches.delete(name)),
        ),
      ),
  );
});

// Titles are duplicated from the app's translations because a service worker
// cannot reuse them while the page is closed.
const NOTICE_TITLES = {
  en: (count) => (count === 1 ? "1 new article" : `${count} new articles`),
  zh: (count) => `${count} 篇新文章`,
  fr: (count) => (count === 1 ? "1 nouvel article" : `${count} nouveaux articles`),
  tr: (count) => `${count} yeni makale`,
};

// A test push carries no articles, so it gets fixed wording instead of an
// article count that would look like real news.
const TEST_NOTICE_TEXT = {
  en: [
    "Test notification",
    "If you can read this, notifications reach this device.",
  ],
  zh: ["测试通知", "看到此消息说明通知可以送达此设备。"],
  fr: [
    "Notification de test",
    "Si vous voyez ceci, les notifications atteignent cet appareil.",
  ],
  tr: [
    "Test bildirimi",
    "Bunu görüyorsanız bildirimler bu cihaza ulaşıyor.",
  ],
};

function noticeLanguage() {
  // The service worker only sees its own navigator.language, not the app's
  // language setting, so a push uses the browser language.
  const language = (self.navigator?.language || "en").toLowerCase();
  const code = language.split("-")[0];
  return NOTICE_TITLES[code] ? code : "en";
}

function noticeTitle(count) {
  return NOTICE_TITLES[noticeLanguage()](count);
}

function readPushNotice(data) {
  try {
    const notice = JSON.parse(data?.text?.() || "");
    const count = Number(notice?.count);
    if (!Number.isFinite(count) || count <= 0) return null;
    return {
      count,
      titles: Array.isArray(notice.titles)
        ? notice.titles.filter((title) => typeof title === "string")
        : [],
      url: typeof notice.url === "string" ? notice.url : "/",
      test: notice.test === true,
    };
  } catch {
    return null;
  }
}

function showPushNotice(notice) {
  const [title, body] = notice.test
    ? TEST_NOTICE_TEXT[noticeLanguage()]
    : [noticeTitle(notice.count), notice.titles.join(" · ")];
  return self.registration.showNotification(title, {
    body,
    icon: "/icon-192x192.png",
    badge: "/icon-192x192.png",
    // A test notice must not replace or close a real article notice, so it
    // gets its own tag.
    tag: notice.test ? "nextflux:test" : "nextflux:new-articles",
    // A new batch replaces the previous notice and still alerts the reader.
    renotify: true,
    data: { url: notice.url, test: notice.test },
  });
}

// No fetch handler: navigation, assets and API calls use the network normally.
