import { Outlet, useLocation } from "react-router-dom";
import "./App.css";
import "m3-ripple/ripple.css";
import { lazy, Suspense, useEffect } from "react";
import { SidebarProvider } from "@/components/ui/sidebar.jsx";
import { authState } from "@/stores/authStore.js";
import { startAutoSync, stopAutoSync } from "@/stores/syncStore.js";
import { settingsState } from "@/stores/settingsStore.js";
import {
  settingsModalOpen,
  settingsRequestedTab,
  settingsTab,
} from "@/stores/modalStore.js";
import { useStore } from "@nanostores/react";
import SettingsModal, {
  SETTINGS_TAB_IDS,
} from "@/components/Settings/Settings.jsx";
import AddFeedModal from "@/components/FeedList/components/AddFeedModal.jsx";
import DiscoverModal from "@/components/FeedList/components/DiscoverModal.jsx";
import AddCategoryModal from "@/components/FeedList/components/AddCategoryModal.jsx";
import { useHotkeys } from "@/hooks/useHotkeys.js";
import AddAccountModal from "@/components/FeedList/components/AddAccountModal.jsx";
import LogoutModal from "@/components/FeedList/components/LogoutModal.jsx";
import RenameModal from "@/components/ArticleList/components/RenameModal.jsx";
import UnsubscribeModal from "@/components/ArticleList/components/UnsubscribeModal.jsx";
import EditFeedModal from "@/components/ArticleList/components/EditFeedModal.jsx";
import { checkIntegrations } from "@/stores/basicInfoStore.js";
import SearchModal from "@/components/Search/SearchModal.jsx";
import { useZoom } from "@/hooks/useZoom.js";
import { useFontLoader } from "@/hooks/useFontLoader.js";
import { useApplyReducedMotionPreference } from "@/hooks/useReducedMotion.js";

const GlobalAudioPlayer = lazy(
  () => import("@/components/GlobalAudio/GlobalAudioPlayer.jsx"),
);

// Store changes used by global effects should not rerender the application shell.
function AppEffects() {
  const { syncInterval } = useStore(settingsState);
  useEffect(() => {
    // 检查认证状态并启动自动同步
    const auth = authState.get();
    if (auth.username) {
      startAutoSync();
    }
    return stopAutoSync;
  }, [syncInterval]);
  // 检查第三方集成状态
  useEffect(() => {
    checkIntegrations();
  }, []);

  useHotkeys();
  useZoom();
  useFontLoader(); // 按需加载字体
  useApplyReducedMotionPreference();
  return null;
}

// 深链接：/settings?tab=... 或 /settings/article/:id?tab=... 打开设置并定位标签。
// 独立成子组件，路由变化只重渲染它，不牵动整个应用外壳。
function SettingsDeepLink() {
  const location = useLocation();
  useEffect(() => {
    const isSettingsPath =
      location.pathname === "/settings" ||
      location.pathname.startsWith("/settings/");
    const params = new URLSearchParams(location.search);
    const requested = isSettingsPath
      ? (params.get("tab") ?? "general")
      : params.get("settings");
    if (requested === null) return;
    const tab = SETTINGS_TAB_IDS.includes(requested) ? requested : "general";
    settingsRequestedTab.set(tab);
    settingsTab.set(tab);
    settingsModalOpen.set(true);
  }, [location.pathname, location.search]);
  return null;
}

function App() {
  return (
    <SidebarProvider className="bg-sidebar">
      <AppEffects />
      <SettingsDeepLink />
      <Outlet />
      <SettingsModal />
      <AddFeedModal />
      <DiscoverModal />
      <AddCategoryModal />
      <LogoutModal />
      <AddAccountModal />
      <RenameModal />
      <UnsubscribeModal />
      <EditFeedModal />
      <SearchModal />
      <Suspense fallback={null}>
        <GlobalAudioPlayer />
      </Suspense>
    </SidebarProvider>
  );
}

export default App;
