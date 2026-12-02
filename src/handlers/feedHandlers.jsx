import i18next from "i18next";
import { toast } from "sonner";
import minifluxAPI from "@/api/miniflux.js";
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
      await forceSync();
    })(),
    {
      loading: i18next.t("common.loading"),
      success: i18next.t("common.success"),
      error: i18next.t("common.error"),
    },
  );
};
