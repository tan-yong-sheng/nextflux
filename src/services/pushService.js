import { sessionAccount } from "@/stores/authStore";
import { reportError } from "@/lib/errors.js";
import { decodeBase64Url } from "@/domain/push/vapidKey.js";
import { subscriptionPlan } from "@/domain/push/subscriptionPlan.js";
import {
  buildPushProfile,
  pushProfilePayload,
} from "@/domain/push/pushProfile.js";
import { supportsBackgroundPush } from "@/domain/push/eligibility.js";
import { hiddenFeedIds as hiddenFeedIdList } from "@/domain/notifications/hiddenFeeds.js";
import { feeds, loadFeeds } from "@/stores/feedsStore.js";
import { settingsState } from "@/stores/settingsStore.js";

const VAPID_PATH = "/api/push/vapid-public-key";
const SUBSCRIBE_PATH = "/api/push/subscribe";
const UNSUBSCRIBE_PATH = "/api/push/unsubscribe";
const TEST_PATH = "/api/push/test";

// The last subscription handed to this device. The sync fallback uses it to
// stay quiet while the push endpoint is the one delivering notices.
let activeSubscription = null;

export function supportsPush() {
  return (
    typeof window !== "undefined" &&
    typeof navigator !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

/**
 * True when background push is offered on this device.
 *
 * The browser must support the push APIs, and the app must be one that is
 * used away from the tab: an installed application, or Android. A plain
 * desktop browser keeps the in-app notice instead.
 *
 * This reads the platform only. Whether this deployment has a push backend at
 * all is a separate question, answered when the device calls one: a static
 * deployment serves no `/api/push/*` route.
 */
export function pushEligible() {
  return supportsPush() && supportsBackgroundPush();
}

export function hasActivePushSubscription() {
  return Boolean(activeSubscription);
}

function authHeaders(account = sessionAccount) {
  if (account?.authType === "token" && account.token) {
    return { "X-Auth-Token": account.token };
  }
  if (account?.username && account?.password) {
    return {
      Authorization: `Basic ${btoa(`${account.username}:${account.password}`)}`,
    };
  }
  return {};
}

// The feeds this device hides. The server builds the pushed notice and does
// not know the visibility of the device, so the ids travel with the
// subscription. The store hydrates asynchronously after startup, so wait for
// the first load: registering before it would report no hidden feeds and a
// webhook could then push a feed the reader hid.
async function hiddenFeedIds() {
  if (feeds.get().length === 0) await loadFeeds();
  return hiddenFeedIdList(
    feeds.get(),
    settingsState.get().showHiddenFeeds,
  );
}

// The last profile built from stored history, and the last state posted to
// the server. A read failure must not look like "this reader muted nothing":
// the first build is kept, and once nothing has been built the profile is left
// out of the write so the server keeps its copy.
let lastBuiltProfile = null;
// Overlapping builds (a subscribe racing a sync) must not let the older one
// win the cache, so only the newest generation may write it.
let profileBuildGeneration = 0;

// The derived ranking profile, refreshed on every subscription write so a
// mute made since the last sync reaches the push backend without a manual
// re-subscribe. Returns null while nothing has ever built successfully.
async function pushProfile() {
  const generation = ++profileBuildGeneration;
  try {
    const payload = pushProfilePayload(await buildPushProfile());
    if (generation === profileBuildGeneration) lastBuiltProfile = payload;
  } catch {
    // A profile is an optimization, never a reason to fail a subscription.
  }
  return lastBuiltProfile;
}

// The fields a subscription write can carry; an unknown profile is omitted so
// the server keeps its copy rather than clearing it.
function subscriptionBody(subscription, hidden, profile) {
  const body = { ...subscription.toJSON(), hiddenFeedIds: hidden };
  if (profile) body.profile = profile;
  return body;
}

async function postJson(path, body, { keepalive = false } = {}) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...authHeaders() },
    body: JSON.stringify(body),
    // A logout ends the session while the request is still running, so the
    // unregister has to survive the page unload.
    keepalive,
    // The sync run waits on this registration, so a stalled request must not
    // hold it.
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    throw new Error(`push_endpoint_${response.status}`);
  }
  const result = await response.json().catch(() => null);
  // A self-hosted build without the push backend answers with the app shell
  // instead of the backend result, so only an explicit success counts.
  if (!result || result.ok !== true) {
    throw new Error("push_endpoint_not_available");
  }
  return result;
}

export function decodeVapidKey(value) {
  return decodeBase64Url(value);
}

async function fetchVapidKey() {
  const response = await fetch(VAPID_PATH, {
    headers: { accept: "application/json" },
    // The sync run waits for this request, so it must not hang forever.
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) return null;
  const body = await response.json().catch(() => null);
  return body?.key || null;
}

async function currentRegistration() {
  if (!("serviceWorker" in navigator)) return null;
  const existing = await navigator.serviceWorker.getRegistration();
  // On the very first opt-in the worker may still be installing - or the
  // first registration itself may still be in flight - and a registration
  // without an active worker cannot subscribe. Ready resolves once an
  // active worker is available, so wait for it with a short cap; on builds
  // without a worker it never settles and the cap returns what we have.
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 8000));
  const ready = await Promise.race([navigator.serviceWorker.ready, timeout]);
  return ready || existing || null;
}

// The startup registration runs in parallel with the first sync; the notice
// gate waits for it so a push-enabled device never also raises a local notice.
let pendingRegistration = null;

export function awaitPushRegistration() {
  return pendingRegistration ?? Promise.resolve();
}

/**
 * The subscription this device already holds, if any.
 *
 * A device that subscribed before the gate, or a tab sharing the origin with
 * an installed copy, still receives server pushes. Passing it to
 * `subscriptionPlan` is what makes the device adopt it instead of reporting
 * "unsupported".
 */
async function existingSubscription() {
  if (!("serviceWorker" in navigator)) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager?.getSubscription?.()) ?? null;
}

/**
 * Subscribe this device and register the endpoint with the app's own server so
 * Miniflux webhooks can reach it. Safe to call on every start: an existing
 * subscription is reused and only re-sent to the server.
 */
export function subscribeToPush() {
  return enqueuePushWrite(subscribeNow);
}

async function subscribeNow() {
  // The gate stops creating a subscription; it does not revoke one that
  // already exists. What that means on this device is decided up front, by a
  // pure function, so no key fetch or subscribe call can happen first.
  const eligible = pushEligible();
  // Only an ineligible device can reach the adopt branch, so this lookup is
  // skipped entirely where a subscription is going to be created anyway.
  const existing = eligible ? null : await existingSubscription();
  const plan = subscriptionPlan({
    eligible,
    permission:
      typeof Notification === "undefined" ? "default" : Notification.permission,
    hasSubscription: Boolean(existing),
  });
  if (plan === "unsupported") {
    // Nothing is delivering here. A subscription adopted earlier may have been
    // revoked since, and leaving it marked active would keep the local notice
    // suppressed until a reload.
    activeSubscription = null;
    return "unsupported";
  }
  if (plan === "denied") {
    // A subscription needs permission, so a denied device holds none: whatever
    // was active before is gone.
    activeSubscription = null;
    return "denied";
  }
  if (plan === "adopt") {
    // The subscription can outlive the server's record of it (a reset
    // namespace, a redeploy, or a subscribe call that failed earlier), and it
    // can outlive the VAPID key it was made with. Both are checked before the
    // device is treated as delivering: registering it again refreshes the
    // server's record, and a key mismatch means pushes would be signed with a
    // key this subscription does not have, so the local notice is the honest
    // answer. A stale subscription is left alone - the eligible copy sharing
    // this origin replaces it on its own sync.
    const key = await fetchVapidKey();
    if (!key || !sameKey(existing.options?.applicationServerKey, decodeVapidKey(key))) {
      activeSubscription = null;
      return "unsupported";
    }
    try {
      // Built through the same helper as every other write, so a profile that
      // could not be built this time is left out instead of clearing the copy
      // the server already has.
      await postJson(
        SUBSCRIBE_PATH,
        subscriptionBody(existing, await hiddenFeedIds(), await pushProfile()),
      );
    } catch (error) {
      // A deployment with no push backend answers with the app shell instead
      // of a result. That is an expected answer, not a fault worth logging on
      // every start.
      if (error?.message !== "push_endpoint_not_available") {
        reportError(error, "notifications.push.adopt");
      }
      activeSubscription = null;
      return "unsupported";
    }
    activeSubscription = existing;
    return "subscribed";
  }

  const registration = await currentRegistration();
  if (!registration) {
    // No service worker means no subscription can exist, so whatever was
    // active before is gone.
    activeSubscription = null;
    return "unsupported";
  }

  const key = await fetchVapidKey();
  let subscription = await registration.pushManager.getSubscription();
  // A subscription made with an older VAPID key would be rejected by the
  // server, so replace it instead of re-sending it forever.
  if (subscription && key && !sameKey(subscription.options?.applicationServerKey, decodeVapidKey(key))) {
    await subscription.unsubscribe();
    subscription = null;
  }
  if (!subscription) {
    if (!key) {
      // The deployment has no VAPID key, so nothing can be delivered.
      activeSubscription = null;
      return "unconfigured";
    }
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeVapidKey(key),
    });
  }

  await postJson(
    SUBSCRIBE_PATH,
    subscriptionBody(subscription, await hiddenFeedIds(), await pushProfile()),
  );
  activeSubscription = subscription;
  return "subscribed";
}

// The sync runs this after every automatic sync, and almost none of
// those change what the server needs, so the last posted state is remembered
// and an identical one costs no request - but only briefly: the webhook drops
// endpoints that answer 404/410, and a permanent skip would leave this device
// unregistered with no way back.
const PUSH_STATE_TTL_MS = 60 * 60 * 1000;
let lastSyncedPushState = null;
let lastSyncedAt = 0;
let pushWriteQueue = Promise.resolve();

// Every call that changes the server's record of this device - subscribing,
// unsubscribing, releasing the endpoint and refreshing the hidden feeds - goes
// through this one queue. A run that started before the reader's decision must
// not finish after it and put the old state back.
function enqueuePushWrite(task) {
  const run = pushWriteQueue.then(task, task);
  pushWriteQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/**
 * Report the current hidden feeds to the server. The reader can hide or show
 * a feed at any time, so the device refreshes its record after each sync.
 */
export function syncPushHiddenFeeds() {
  return enqueuePushWrite(reportPushState);
}

async function reportPushState() {
  try {
    const registration = await currentRegistration();
    const subscription = await registration?.pushManager?.getSubscription?.();
    if (!subscription) {
      lastSyncedPushState = null;
      return "unsubscribed";
    }
    const hidden = await hiddenFeedIds();
    const profile = await pushProfile();
    const state = JSON.stringify({
      endpoint: subscription.endpoint,
      keys: subscription.toJSON().keys,
      hidden,
      profile,
    });
    if (
      state === lastSyncedPushState &&
      Date.now() - lastSyncedAt < PUSH_STATE_TTL_MS
    ) {
      return "subscribed";
    }
    await postJson(SUBSCRIBE_PATH, subscriptionBody(subscription, hidden, profile));
    lastSyncedPushState = state;
    lastSyncedAt = Date.now();
    return "subscribed";
  } catch (error) {
    reportError(error, "notifications.push");
    return "failed";
  }
}

async function currentEndpoint() {
  if (activeSubscription) return activeSubscription.endpoint;
  const registration = await currentRegistration();
  const subscription = await registration?.pushManager?.getSubscription?.();
  return subscription?.endpoint ?? null;
}

/**
 * Ask the server to push a fixed test notice to every subscribed device. A
 * "sent" result proves delivery only; article detection is a separate path.
 */
export async function sendTestPush() {
  if (!pushEligible()) return "unsupported";
  try {
    // Enabling notifications registers this device in the background, so a
    // test sent too early would report "no subscribed devices" for a
    // subscription that is about to exist.
    await awaitPushRegistration();
    const endpoint = await currentEndpoint();
    const result = await postJson(TEST_PATH, { endpoint });
    // Only this device's own delivery counts: another phone receiving the
    // notice says nothing about this one.
    if (result.delivered === true) return "sent";
    if (result.devices === 0) return "unsubscribed";
    // The server knows other devices but not this one, so nothing was sent here.
    if (result.delivered === null) return "unregistered";
    return "failed";
  } catch (error) {
    // A self-hosted build answers with the app shell instead of a result, so
    // this is an expected answer, not a fault worth logging.
    if (error.message === "push_endpoint_not_available") return "unavailable";
    reportError(error, "notifications.push.test");
    return "failed";
  }
}

export function unsubscribeFromPush() {
  return enqueuePushWrite(unsubscribeNow);
}

async function unsubscribeNow() {
  const registration = await currentRegistration();
  const subscription = await registration?.pushManager?.getSubscription?.();
  if (!subscription) {
    activeSubscription = null;
    return "unsubscribed";
  }

  // Drop the browser subscription even when the server call fails: the switch
  // must stop pushes now, and a leftover server record is pruned once a push
  // reaches a dead endpoint. The caller reports the failure to the reader.
  try {
    await postJson(UNSUBSCRIBE_PATH, { endpoint: subscription.endpoint });
  } catch (error) {
    // A build without the push backend has nothing to unregister.
    if (error?.message !== "push_endpoint_not_available") throw error;
  } finally {
    await subscription.unsubscribe();
    activeSubscription = null;
  }
  return "unsubscribed";
}

/**
 * Drop this device's endpoint on the server. Used when the session ends, so
 * another account on the same device does not keep receiving the first
 * account's articles.
 */
export function releasePushEndpoint() {
  return enqueuePushWrite(releasePushEndpointNow);
}

async function releasePushEndpointNow() {
  const registration = await currentRegistration();
  const subscription = await registration?.pushManager?.getSubscription?.();
  if (!subscription) return;
  try {
    await postJson(
      UNSUBSCRIBE_PATH,
      { endpoint: subscription.endpoint },
      { keepalive: true },
    );
  } catch {
    /* The session ends anyway; the server prunes dead endpoints. */
  }
}

// Logging out or switching account ends the session: the endpoint of the old
// account must not stay registered for this device.
if (typeof window !== "undefined") {
  window.addEventListener("nextflux:logout", () => {
    void releasePushEndpoint();
  });
}

/** Compare a PushSubscription key (ArrayBuffer) with the decoded VAPID key. */
function sameKey(applicationServerKey, expected) {
  if (!applicationServerKey || !expected) return false;
  const actual = new Uint8Array(applicationServerKey);
  return (
    actual.length === expected.length &&
    actual.every((value, index) => value === expected[index])
  );
}

/** Turn push on when the setting is enabled, ignoring failures on self-hosted builds.
 * Re-registering on every start also restores an endpoint the server pruned
 * after a 410 response.
 */
// Enable and disable can overlap: a slow subscribe finishing after an
// unsubscribe would silently re-register the device, so runs are chained. They
// share the push write queue with the hidden-feed refresh for the same reason.
export async function syncPushState(enabled) {
  const run = enqueuePushWrite(async () => {
    try {
      return enabled ? await subscribeNow() : await unsubscribeNow();
    } catch (error) {
      reportError(error, "notifications.push");
      return "failed";
    }
  });
  pendingRegistration = run;
  try {
    return await run;
  } finally {
    if (pendingRegistration === run) pendingRegistration = null;
  }
}
