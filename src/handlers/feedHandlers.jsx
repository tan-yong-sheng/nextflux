import i18next from "i18next";
import { toast } from "sonner";
import minifluxAPI from "@/api/miniflux.js";
import { feeds } from "@/stores/feedsStore.js";
import { forceSync } from "@/stores/syncStore.js";

export const handleRefresh = (feedId) => {
  if (!feedId) return;

  return toast.promise(
    (async () => {
      await minifluxAPI.refreshFeed(feedId);
      await forceSync();
    })(),
    {
      loading: i18next.t("common.loading"),
      success: i18next.t("common.success"),
      error: i18next.t("common.error"),
    },
  );
};

// Miniflux accepts a partial feed update, so only `disabled` is sent: the
// server keeps every other field it already has.
export const handleToggleFeedDisabled = (feed) => {
  if (!feed?.id) return;
  const disabled = !feed.disabled;

  return toast.promise(
    (async () => {
      await minifluxAPI.updateFeed(feed.id, { disabled });
      // The PUT echo is not evidence: a release that ignores the field answers
      // with the old value or an empty body. The follow-up sync reloads the
      // feed list, so read the stored state back and only trust that.
      await forceSync();
      const stored = feeds.get().find((item) => item.id === feed.id);
      if (stored && Boolean(stored.disabled) !== disabled) {
        throw new Error("feedToggleUnsupported");
      }
    })(),
    {
      loading: i18next.t("common.loading"),
      success: i18next.t("common.success"),
      error: (error) =>
        error?.message === "feedToggleUnsupported"
          ? i18next.t("feed.toggleDisabledUnsupported")
          : i18next.t("common.error"),
    },
  );
};
