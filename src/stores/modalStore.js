import { atom, computed } from "nanostores";

export const addFeedModalOpen = atom(false);
export const discoverModalOpen = atom(false);
export const addAccountModalOpen = atom(false);
export const editFeedModalOpen = atom(false);
export const unsubscribeModalOpen = atom(false);
export const renameModalOpen = atom(false);
export const addCategoryModalOpen = atom(false);
export const logoutModalOpen = atom(false);
export const searchDialogOpen = atom(false);
export const settingsModalOpen = atom(false);

// 设置深链接：?settings=general|appearance|... 打开对应标签
export const settingsTab = atom("general");

// 设置深链接请求的标签；null 表示普通打开（不定位标签）
export const settingsRequestedTab = atom(null);

// 每次深链接导航递增，让重复请求同一标签也能被消费方重新应用
// （值相同则依赖不变，React effect 会跳过）
export const settingsRequestSeq = atom(0);

// 存储当前操作的 feedId（用于侧边栏右键菜单）
export const currentFeedId = atom(null);
// 存储当前操作的 categoryId（用于侧边栏右键菜单）
export const currentCategoryId = atom(null);

export const isModalOpen = computed(
  [
    addFeedModalOpen,
    discoverModalOpen,
    addAccountModalOpen,
    editFeedModalOpen,
    unsubscribeModalOpen,
    renameModalOpen,
    addCategoryModalOpen,
    logoutModalOpen,
    searchDialogOpen,
    settingsModalOpen,
  ],
  (...args) => {
    return args.some(Boolean);
  },
);
