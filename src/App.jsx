import { Outlet, useLocation } from "react-router-dom";
import "./App.css";
import "m3-ripple/ripple.css";
import { lazy, Suspense, useEffect, useState } from "react";
import { SidebarProvider } from "@/components/ui/sidebar.jsx";
import { authState } from "@/stores/authStore.js";
import { startAutoSync, stopAutoSync } from "@/stores/syncStore.js";
import { settingsState } from "@/stores/settingsStore.js";
import {
  addAccountModalOpen,
  addCategoryModalOpen,
  addFeedModalOpen,
  discoverModalOpen,
  editFeedModalOpen,
  logoutModalOpen,
  renameModalOpen,
  searchDialogOpen,
  settingsModalOpen,
  settingsRequestedTab,
  settingsRequestSeq,
  settingsTab,
  unsubscribeModalOpen,
} from "@/stores/modalStore.js";
import { useStore } from "@nanostores/react";
import { resolveSettingsDeepLink } from "@/lib/settingsDeepLink.js";
import { useHotkeys } from "@/hooks/useHotkeys.js";
import { checkIntegrations } from "@/stores/basicInfoStore.js";
import { useZoom } from "@/hooks/useZoom.js";
import { useFontLoader } from "@/hooks/useFontLoader.js";
import { useApplyReducedMotionPreference } from "@/hooks/useReducedMotion.js";

const GlobalAudioPlayer = lazy(
  () => import("@/components/GlobalAudio/GlobalAudioPlayer.jsx"),
);

// 弹窗只在第一次打开时才需要代码：挂载前先取好模块，打开时不再等待。
// Save-Data 用户不做预取，只在实际打开时下载。
function lazyModal(load) {
  const Component = lazy(load);
  return function LazyModal({ gate }) {
    const open = useStore(gate);
    const [mounted, setMounted] = useState(false);
    useEffect(() => {
      if (open) setMounted(true);
    }, [open]);
    useEffect(() => {
      if (mounted || navigator.connection?.saveData) return undefined;
      if (typeof requestIdleCallback === "function") {
        const idle = requestIdleCallback(() => load(), { timeout: 3000 });
        return () => cancelIdleCallback(idle);
      }
      const timer = setTimeout(() => load(), 3000);
      return () => clearTimeout(timer);
    }, [mounted]);
    if (!open && !mounted) return null;
    return (
      <Suspense fallback={null}>
        <Component />
      </Suspense>
    );
  };
}

const SettingsModal = lazyModal(
  () => import("@/components/Settings/Settings.jsx"),
);
const AddFeedModal = lazyModal(
  () => import("@/components/FeedList/components/AddFeedModal.jsx"),
);
const DiscoverModal = lazyModal(
  () => import("@/components/FeedList/components/DiscoverModal.jsx"),
);
const AddCategoryModal = lazyModal(
  () => import("@/components/FeedList/components/AddCategoryModal.jsx"),
);
const LogoutModal = lazyModal(
  () => import("@/components/FeedList/components/LogoutModal.jsx"),
);
const AddAccountModal = lazyModal(
  () => import("@/components/FeedList/components/AddAccountModal.jsx"),
);
const RenameModal = lazyModal(
  () => import("@/components/ArticleList/components/RenameModal.jsx"),
);
const UnsubscribeModal = lazyModal(
  () => import("@/components/ArticleList/components/UnsubscribeModal.jsx"),
);
const EditFeedModal = lazyModal(
  () => import("@/components/ArticleList/components/EditFeedModal.jsx"),
);
const SearchModal = lazyModal(
  () => import("@/components/Search/SearchModal.jsx"),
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
    const tab = resolveSettingsDeepLink(location.pathname, location.search);
    if (tab === null) return;
    settingsRequestedTab.set(tab);
    settingsTab.set(tab);
    settingsRequestSeq.set(settingsRequestSeq.get() + 1);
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
      <SettingsModal gate={settingsModalOpen} />
      <AddFeedModal gate={addFeedModalOpen} />
      <DiscoverModal gate={discoverModalOpen} />
      <AddCategoryModal gate={addCategoryModalOpen} />
      <LogoutModal gate={logoutModalOpen} />
      <AddAccountModal gate={addAccountModalOpen} />
      <RenameModal gate={renameModalOpen} />
      <UnsubscribeModal gate={unsubscribeModalOpen} />
      <EditFeedModal gate={editFeedModalOpen} />
      <SearchModal gate={searchDialogOpen} />
      <Suspense fallback={null}>
        <GlobalAudioPlayer />
      </Suspense>
    </SidebarProvider>
  );
}

export default App;
