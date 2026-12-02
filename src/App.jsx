import { Outlet, useLocation } from "react-router-dom";
import "./App.css";
import "m3-ripple/ripple.css";
import {
  Component as ReactComponent,
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
} from "react";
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
import { reportError } from "@/lib/errors.js";

const GlobalAudioPlayer = lazy(
  () => import("@/components/GlobalAudio/GlobalAudioPlayer.jsx"),
);

// 弹窗代码下载失败时不能把整个阅读器换成错误页：自己吞掉并上报。
class ModalErrorBoundary extends ReactComponent {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    reportError(error, "lazyModal.chunkLoad");
    this.props.onError?.();
  }

  render() {
    if (this.state.failed) return null;
    return this.props.children;
  }
}

// 弹窗只在第一次打开时才需要代码：挂载前先取好模块，打开时不再等待。
// Save-Data 用户不做预取，只在实际打开时下载。
function lazyModal(load, name) {
  return function LazyModal({ gate }) {
    const open = useStore(gate);
    const [mounted, setMounted] = useState(false);
    // React 会缓存失败的 lazy 结果，重新打开时需要一个新的 lazy 组件。
    const [Component, setComponent] = useState(() => lazy(load));
    const retried = useRef(false);
    useEffect(() => {
      if (open) setMounted(true);
    }, [open]);
    useEffect(() => {
      if (mounted || navigator.connection?.saveData) return undefined;
      // 预取失败不应该产生未处理的 rejection，真正渲染时再报错。
      const prefetch = () => {
        load().catch(() => {});
      };
      if (typeof requestIdleCallback === "function") {
        const idle = requestIdleCallback(prefetch, { timeout: 3000 });
        return () => cancelIdleCallback(idle);
      }
      const timer = setTimeout(prefetch, 3000);
      return () => clearTimeout(timer);
    }, [mounted]);
    if (!open && !mounted) return null;
    return (
      <ModalErrorBoundary
        key={name}
        onError={() => {
          // 只重试一次：网络长期不可用时不要陷入重试循环。
          if (retried.current) return;
          retried.current = true;
          setComponent(lazy(load));
        }}
      >
        <Suspense fallback={null}>
          <Component />
        </Suspense>
      </ModalErrorBoundary>
    );
  };
}

const SettingsModal = lazyModal(
  () => import("@/components/Settings/Settings.jsx"),
  "settings",
);
const AddFeedModal = lazyModal(
  () => import("@/components/FeedList/components/AddFeedModal.jsx"),
  "addFeed",
);
const DiscoverModal = lazyModal(
  () => import("@/components/FeedList/components/DiscoverModal.jsx"),
);
const AddCategoryModal = lazyModal(
  () => import("@/components/FeedList/components/AddCategoryModal.jsx"),
  "addCategory",
);
const LogoutModal = lazyModal(
  () => import("@/components/FeedList/components/LogoutModal.jsx"),
  "logout",
);
const AddAccountModal = lazyModal(
  () => import("@/components/FeedList/components/AddAccountModal.jsx"),
  "addAccount",
);
const RenameModal = lazyModal(
  () => import("@/components/ArticleList/components/RenameModal.jsx"),
  "rename",
);
const UnsubscribeModal = lazyModal(
  () => import("@/components/ArticleList/components/UnsubscribeModal.jsx"),
  "unsubscribe",
);
const EditFeedModal = lazyModal(
  () => import("@/components/ArticleList/components/EditFeedModal.jsx"),
  "editFeed",
);
const SearchModal = lazyModal(
  () => import("@/components/Search/SearchModal.jsx"),
  "search",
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
