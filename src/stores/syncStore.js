import { atom } from "nanostores";
import { persistentAtom } from "@nanostores/persistent";
import { getArticleById, getLastSyncTime, isHistorySyncComplete } from "@/db/storage.js";
import { reportError } from "@/lib/errors.js";
import { syncService } from "@/services/syncService.js";
import { settingsState } from "@/stores/settingsStore.js";
import { feeds, loadFeeds } from "@/stores/feedsStore.js";
import {
  collectNewArticleNotice,
  mergeRefreshedNoticeQueue,
  notificationRunEnabled,
  refreshNoticeStatuses,
} from "@/domain/notifications/newArticleNotice.js";
import {
  notificationPermission,
  showNewArticles,
} from "@/services/notificationService.js";
import {
  awaitPushRegistration,
  hasActivePushSubscription,
  syncPushHiddenFeeds,
} from "@/services/pushService.js";

import { sessionAccount } from "@/stores/authStore.js";
import { accountStorageKey } from "@/domain/auth/accounts.js";

export const isOnline = atom(navigator.onLine);
export const isSyncing = atom(false);
export const lastSync = atom(getLastSyncTime());
export const syncProgress = atom({ phase: "idle", received: 0 });

let syncInterval = null;
let controller = null;
let inFlight = null;
let running = false;
let failures = 0;
let retryAfter = 0;

// Articles added by a sync run that failed before the notice was shown. Their
// rows are already committed, so a retry would not report them as added again;
// persisting them lets the next successful run still announce them.
const pendingNoticeArticles = persistentAtom(
  accountStorageKey(sessionAccount, "pendingNewArticleNotice"),
  [],
  {
    encode: (value) => JSON.stringify(value),
    decode: (str) => {
      try {
        const parsed = JSON.parse(str);
        if (!Array.isArray(parsed)) return [];
        // mergeNoticeCandidates destructures every pending item, so drop
        // anything a corrupted write may have left behind.
        return parsed.filter(
          (item) => item && typeof item === "object" && item.id !== undefined && item.id !== null,
        );
      } catch {
        return [];
      }
    },
  },
);

function mergeNoticeCandidates(pending, added) {
  const seen = new Set(pending.map(({ id }) => id));
  const next = [...pending];
  for (const article of added) {
    if (seen.has(article.id)) continue;
    seen.add(article.id);
    next.push({
      id: article.id,
      title: article.title,
      feedId: article.feedId,
      status: article.status,
    });
  }
  // Keep every candidate: the notice count has to reflect what actually
  // arrived, and the queue is emptied once the notice is shown.
  return next;
}

function sync() {
  if (inFlight) return inFlight;
  if (!isOnline.get()) return Promise.resolve();
  controller = new AbortController();
  const signal = controller.signal;
  isSyncing.set(true);
  syncProgress.set({ phase: "loading", received: 0 });
  const settings = settingsState.get();
  let runAllowsNotice = false;
  const newArticles = [];
  const synchronize = async () => {
    signal.throwIfAborted();
    // Wait for the startup push registration: a device that is about to become
    // push-enabled must not also raise a local notice for the same articles.
    await awaitPushRegistration();
    // A device with a push subscription is notified by the server, so the sync
    // run stays quiet to avoid announcing the same articles twice.
    runAllowsNotice =
      !hasActivePushSubscription() &&
      notificationRunEnabled({
        enabled: settings.notifyNewArticles,
        permission: notificationPermission(),
        hadPreviousSync: Boolean(getLastSyncTime()),
        historyComplete: isHistorySyncComplete(),
      });
    const result = await syncService.synchronize({
      signal,
      onBatch: ({ articles, added }) => {
        const progress = syncProgress.get();
        syncProgress.set({
          phase: "background",
          received: progress.received + articles.length,
        });
        if (runAllowsNotice && added?.length) newArticles.push(...added);
      },
    });
    lastSync.set(result);
    failures = 0;
    retryAfter = 0;
    // The server filters pushed notices with the hidden feeds this device
    // reported, so the record has to follow the current visibility. The sync
    // just rewrote the feed records; refresh before reading them.
    if (hasActivePushSubscription()) {
      await loadFeeds();
      void syncPushHiddenFeeds();
    }
    if (runAllowsNotice) {
      // The queue can carry articles from an earlier failed run, and their
      // stored status is only a snapshot: the user may have read one since.
      // Read the current status back before offering them again. An empty
      // queue costs nothing here.
      const previousQueued = pendingNoticeArticles.get();
      const refreshed = await refreshNoticeStatuses(
        previousQueued,
        async (id) => (await getArticleById(id))?.status ?? null,
      );
      // Another tab may have rewritten the queue while the statuses were read
      // (browsers without Web Locks), so fold the refresh into the queue as it
      // stands now rather than overwriting it.
      const latestQueued = pendingNoticeArticles.get();
      const queued = mergeRefreshedNoticeQueue(
        latestQueued,
        previousQueued,
        refreshed,
      );
      // Persist every change, not only removals: a status that flips to
      // "read" must survive a later run whose status read fails, otherwise
      // the stale snapshot announces the article again.
      const changed =
        queued.length !== latestQueued.length ||
        queued.some(
          (article, index) =>
            article.id !== latestQueued[index]?.id ||
            article.status !== latestQueued[index]?.status,
        );
      if (changed) {
        pendingNoticeArticles.set(queued);
      }
      const candidates = mergeNoticeCandidates(queued, newArticles);
      if (candidates.length) {
        // This sync may have changed feed visibility; refresh before deciding.
        // A failed refresh leaves the queue intact for the next run.
        if (!(await loadFeeds())) return result;
        const notice = collectNewArticleNotice(
          candidates,
          feeds.get(),
          settingsState.get().showHiddenFeeds,
        );
        if (!notice) {
          pendingNoticeArticles.set([]);
          return result;
        }
        try {
          await showNewArticles(notice);
          pendingNoticeArticles.set([]);
        } catch (noticeError) {
          reportError(noticeError, "notification.show");
        }
      }
    }
    return result;
  };
  // Serialize browser tabs sharing the same IndexedDB and synchronization watermark.
  inFlight = (
    navigator.locks
      ? navigator.locks.request(
          `nextflux:sync:${sessionAccount.databaseName}`,
          { signal },
          synchronize,
        )
      : synchronize()
  )
    .catch((syncError) => {
      if (signal.aborted) return;
      if (runAllowsNotice && newArticles.length) {
        pendingNoticeArticles.set(
          mergeNoticeCandidates(pendingNoticeArticles.get(), newArticles),
        );
      }
      failures += 1;
      retryAfter =
        Date.now() + Math.min(30 * 60_000, 30_000 * 2 ** (failures - 1));
      reportError(syncError, "sync.run");
    })
    .finally(() => {
      isSyncing.set(false);
      syncProgress.set({ ...syncProgress.get(), phase: "idle" });
      inFlight = null;
      controller = null;
    });
  return inFlight;
}

async function performSync() {
  if (
    !running ||
    document.visibilityState === "hidden" ||
    !isOnline.get() ||
    inFlight ||
    Date.now() < retryAfter
  )
    return;
  const lastSyncTime = getLastSyncTime();
  const interval = Number.parseInt(settingsState.get().syncInterval, 10);
  // Disabling periodic sync must not prevent a new account from loading its first page.
  if (
    !lastSyncTime ||
    !isHistorySyncComplete() ||
    (interval > 0 && Date.now() - lastSyncTime >= interval * 60_000)
  ) {
    await sync();
  }
}

function onOnline() {
  isOnline.set(true);
  performSync();
}
function onOffline() {
  isOnline.set(false);
}

export function startAutoSync() {
  stopAutoSync();
  running = true;
  isOnline.set(navigator.onLine);
  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
  document.addEventListener("visibilitychange", performSync);
  window.addEventListener("nextflux:logout", cancelSync);
  syncInterval = setInterval(performSync, 30_000);
  performSync();
}

export function stopAutoSync() {
  running = false;
  if (syncInterval) clearInterval(syncInterval);
  syncInterval = null;
  window.removeEventListener("online", onOnline);
  window.removeEventListener("offline", onOffline);
  document.removeEventListener("visibilitychange", performSync);
  // Keep logout cancellation registered even if App unmounts during a request.
}

function cancelSync() {
  stopAutoSync();
  controller?.abort();
  window.removeEventListener("nextflux:logout", cancelSync);
}

export function forceSync() {
  // A sync already running may have read the data before the change that
  // asked for this one (a feed toggle, a refresh), so wait for it and run a
  // fresh pass instead of joining a run that cannot see the new state.
  const pending = inFlight;
  if (!pending) return sync();
  // Logout aborts the run it was waiting on and closes the database; starting a
  // fresh sync then would read with the old session, so an aborted run ends here.
  const signal = controller?.signal;
  const rerun = () => (signal?.aborted ? Promise.resolve() : sync());
  return pending.then(rerun, rerun);
}
