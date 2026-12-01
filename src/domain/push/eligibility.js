/**
 * When background push is worth offering.
 *
 * A plain desktop browser can show a system notification, but there is no
 * useful case for registering it with a push service: the reader keeps the
 * tab open, the in-app sync notice already covers it, and a desktop push
 * arrives for the same articles the open tab is about to fetch anyway.
 *
 * Background push pays for itself where the app is not running: an installed
 * PWA on any platform, and any Android browser. Those are the environments
 * this app is installed on, and the only ones where a notification can
 * arrive while the reader is away.
 */

/** True when the page runs as an installed application, not a browser tab. */
export function isInstalledApp() {
  if (typeof window === "undefined") return false;
  if (window.navigator?.standalone === true) return true;
  const displayMode = window.matchMedia?.("(display-mode: standalone)");
  if (displayMode?.matches) return true;
  // iOS Safari reports the installed app through the media feature only.
  const minimalUi = window.matchMedia?.("(display-mode: minimal-ui)");
  return Boolean(minimalUi?.matches);
}

/** True on Android, where the app is installed from the browser. */
export function isAndroid() {
  if (typeof navigator === "undefined") return false;
  return /Android/i.test(navigator.userAgent || "");
}

/**
 * True when this device can receive a background push worth having.
 *
 * The browser must support the push APIs at all, and the app must be one
 * that is used away from the tab.
 */
export function supportsBackgroundPush({
  serviceWorker = typeof navigator !== "undefined" && "serviceWorker" in navigator,
  pushManager = typeof window !== "undefined" && "PushManager" in window,
  notification = typeof window !== "undefined" && "Notification" in window,
  installed = isInstalledApp(),
  android = isAndroid(),
} = {}) {
  return Boolean(
    serviceWorker && pushManager && notification && (installed || android),
  );
}
