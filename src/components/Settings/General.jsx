import { useState } from "react";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { settingsState, updateSettings } from "@/stores/settingsStore";
import {
  CircleCheck,
  CircleDot,
  ClockArrowDown,
  ClockArrowUp,
  Eye,
  FolderOpen,
  RefreshCw,
  CalendarDays,
  BellRing,
} from "lucide-react";
import { useStore } from "@nanostores/react";
import {
  ItemWrapper,
  SelItem,
  SwitchItem,
} from "@/components/ui/settingItem.jsx";
import Language from "@/components/Settings/components/Language.jsx";
import { useTranslation } from "react-i18next";
import SettingIcon from "@/components/ui/SettingIcon";
import {
  notificationPermission,
  requestNotificationPermission,
  supportsNotifications,
} from "@/services/notificationService";
import { sendTestPush, pushEligible, syncPushState } from "@/services/pushService";
import { toast } from "sonner";
export default function General() {
  const {
    sortDirection,
    sortField,
    showHiddenFeeds,
    markAsReadOnScroll,
    syncInterval,
    defaultExpandCategory,
    showUnreadByDefault,
    notifyNewArticles,
  } = useStore(settingsState);
  const { t } = useTranslation();
  const [testPushBusy, setTestPushBusy] = useState(false);
  // Background push only pays off where the app is used away from the tab.
  const backgroundPushAvailable = pushEligible();
  const toggleNotifications = async (checked) => {
    if (!checked) {
      updateSettings({ notifyNewArticles: false });
      const result = await syncPushState(false);
      // The server may still hold this endpoint; say so instead of pretending.
      if (result === "failed") {
        toast.error(t("settings.general.notifyDisableFailed"));
      }
      return;
    }
    if (!supportsNotifications()) {
      toast.error(t("settings.general.notifyUnsupported"));
      return;
    }
    const permission = await requestNotificationPermission();
    if (permission === "denied") {
      toast.error(t("settings.general.notifyDenied"));
      return;
    }
    if (permission !== "granted") return;
    updateSettings({ notifyNewArticles: true });
    // Self-hosted builds have no push endpoint; the sync-driven system
    // notification still covers the case where the app's tab is visible.
    const result = await syncPushState(true);
    // A hosted build can refuse the subscription, so the reader has to know
    // that the switch is on without any background push behind it. A
    // self-hosted build reports "unconfigured" on purpose: the sync-driven
    // notice is the supported fallback there.
    if (result === "failed") {
      toast.error(t("settings.general.notifyEnableFailed"));
    }
  };

  const sendTestNotification = async () => {
    setTestPushBusy(true);
    const result = await sendTestPush();
    setTestPushBusy(false);
    const message = {
      sent: "testNotificationSent",
      unsubscribed: "testNotificationNone",
      unavailable: "testNotificationUnavailable",
      unregistered: "testNotificationUnregistered",
      unsupported: "testPushUnsupported",
    }[result];
    if (result === "sent") {
      toast.success(t(`settings.general.${message}`));
      return;
    }
    // Not failures of this device: say what is missing without an error toast.
    if (result === "unavailable" || result === "unsubscribed" || result === "unregistered") {
      toast.warning(t(`settings.general.${message}`));
      return;
    }
    toast.error(t(`settings.general.${message ?? "testNotificationFailed"}`));
  };
  return (
    <>
      <Language />
      <ItemWrapper title={t("settings.general.sync")}>
        <SelItem
          label={t("settings.general.syncInterval")}
          icon={
            <SettingIcon variant="default">
              <RefreshCw />
            </SettingIcon>
          }
          settingName="syncInterval"
          settingValue={syncInterval}
          options={[
            {
              value: "0",
              label: t("settings.general.syncOff"),
            },
            {
              value: "5",
              label: t("settings.general.sync5min"),
            },
            {
              value: "15",
              label: t("settings.general.sync15min"),
            },
            {
              value: "30",
              label: t("settings.general.sync30min"),
            },
            {
              value: "60",
              label: t("settings.general.sync1hour"),
            },
          ]}
        />
        <SwitchItem
          label={t("settings.general.notifyNewArticles")}
          description={t(
            backgroundPushAvailable
              ? "settings.general.notifyNewArticlesDescription"
              : "settings.general.notifyNewArticlesInAppOnly",
          )}
          icon={
            <SettingIcon variant="default">
              <BellRing />
            </SettingIcon>
          }
          settingName="notifyNewArticles"
          settingValue={
            notifyNewArticles && notificationPermission() === "granted"
          }
          onChange={toggleNotifications}
        />
        {backgroundPushAvailable &&
          notifyNewArticles &&
          notificationPermission() === "granted" && (
            <div className="flex min-h-12 items-center justify-between gap-2 bg-secondary/60 px-2.5 py-2 dark:bg-secondary/30">
              <div className="min-w-0">
                <p className="text-sm">{t("settings.general.testNotification")}</p>
                <p className="text-xs text-muted-foreground">
                  {t("settings.general.testNotificationHint")}
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                disabled={testPushBusy}
                onClick={sendTestNotification}
              >
                {testPushBusy && <Spinner data-icon="inline-start" />}
                {t("settings.general.testNotificationSend")}
              </Button>
            </div>
          )}
      </ItemWrapper>
      <ItemWrapper title={t("settings.general.feeds")}>
        <SwitchItem
          label={t("settings.general.showHiddenFeeds")}
          icon={
            <SettingIcon variant="purple">
              <Eye />
            </SettingIcon>
          }
          settingName="showHiddenFeeds"
          settingValue={showHiddenFeeds}
        />
        <Separator />
        <SwitchItem
          label={t("settings.general.defaultExpandCategory")}
          icon={
            <SettingIcon variant="blue">
              <FolderOpen />
            </SettingIcon>
          }
          settingName="defaultExpandCategory"
          settingValue={defaultExpandCategory}
        />
      </ItemWrapper>
      <ItemWrapper title={t("settings.general.articleList")}>
        <SelItem
          label={t("settings.general.sortItems")}
          icon={
            <SettingIcon variant="blue">
              {sortDirection === "desc" ? <ClockArrowDown /> : <ClockArrowUp />}
            </SettingIcon>
          }
          settingName="sortDirection"
          settingValue={sortDirection}
          options={[
            {
              value: "desc",
              label: t("settings.general.sortDesc"),
            },
            {
              value: "asc",
              label: t("settings.general.sortAsc"),
            },
          ]}
        />
        <Separator />
        <SelItem
          label={t("settings.general.sortField")}
          icon={
            <SettingIcon variant="blue">
              <CalendarDays />
            </SettingIcon>
          }
          settingName="sortField"
          settingValue={sortField}
          options={[
            {
              value: "published_at",
              label: t("settings.general.sortByPublishDate"),
            },
            {
              value: "created_at",
              label: t("settings.general.sortByCreateDate"),
            },
          ]}
        />
        <Separator />
        <SwitchItem
          label={t("settings.general.showUnreadByDefault")}
          description={t("settings.general.showUnreadByDefaultDescription")}
          icon={
            <SettingIcon variant="amber">
              <CircleDot className="p-1 fill-current" />
            </SettingIcon>
          }
          settingName="showUnreadByDefault"
          settingValue={showUnreadByDefault}
        />
        <Separator />
        <SwitchItem
          label={t("settings.general.markAsReadOnScroll")}
          icon={
            <SettingIcon variant="red">
              <CircleCheck />
            </SettingIcon>
          }
          settingName="markAsReadOnScroll"
          settingValue={markAsReadOnScroll}
        />
      </ItemWrapper>
    </>
  );
}
