"use client";

import type { Vec2 } from "apeiro";
import { createContext, use, useState, type ReactNode } from "react";
import { useStore } from "zustand";
import { createStore, type StoreApi } from "zustand/vanilla";

// Панель слева от холста: одна за раз.
export type BoardSidePanel = "history" | "resolved-comments";

// Только состояние интерфейса доски: версии и комментарии лежат в TanStack Query.
export type BoardUiState = {
  sidePanel: BoardSidePanel | null;
  previewVersionId: string | null;
  restoreOpen: boolean;
  // Версия, которую восстанавливает этот участник: на своё событие не показываем
  // второе уведомление.
  ownRestore: { versionId: string; seen: boolean; answered: boolean } | null;
  shareOpen: boolean;
  exportOpen: boolean;
  exportAreaActive: boolean;
  commentDraft: Vec2 | null;
  openThreadId: string | null;

  toggleHistory: () => void;
  closeHistory: () => void;
  previewVersion: (id: string | null) => void;
  setRestoreOpen: (open: boolean) => void;
  startRestore: (versionId: string) => void;
  restoreSucceeded: () => void;
  restoreFailed: () => void;
  // Пришло событие о восстановлении: true, если это наше.
  takeOwnRestore: (versionId: string) => boolean;
  forgetOwnRestore: () => void;
  setShareOpen: (open: boolean) => void;
  setExportOpen: (open: boolean) => void;
  startExportArea: () => void;
  stopExportArea: () => void;
  startComment: (at: Vec2) => void;
  openThread: (id: string) => void;
  closeComment: () => void;
  toggleResolvedComments: () => void;
  closeResolvedComments: () => void;
};

const previewClosed = { previewVersionId: null, restoreOpen: false } as const;
const commentClosed = { commentDraft: null, openThreadId: null } as const;

export function createBoardUiStore(): StoreApi<BoardUiState> {
  return createStore<BoardUiState>()((set, get) => ({
    sidePanel: null,
    previewVersionId: null,
    restoreOpen: false,
    ownRestore: null,
    shareOpen: false,
    exportOpen: false,
    exportAreaActive: false,
    commentDraft: null,
    openThreadId: null,

    toggleHistory: () =>
      set((state) =>
        state.sidePanel === "history"
          ? { sidePanel: null, ...previewClosed }
          : { sidePanel: "history", ...commentClosed },
      ),
    // Просмотр версии закрываем всегда, а панель — только если открыта история.
    closeHistory: () =>
      set((state) => ({
        ...previewClosed,
        ...(state.sidePanel === "history" && { sidePanel: null }),
      })),
    previewVersion: (id) =>
      set({ previewVersionId: id, ...(id === null && { restoreOpen: false }) }),
    setRestoreOpen: (open) => set({ restoreOpen: open }),
    startRestore: (versionId) =>
      set({ ownRestore: { versionId, seen: false, answered: false } }),
    restoreSucceeded: () =>
      set(({ ownRestore }) => ({
        sidePanel: null,
        ...previewClosed,
        ownRestore:
          ownRestore && !ownRestore.seen
            ? { ...ownRestore, answered: true }
            : null,
      })),
    restoreFailed: () => set({ ownRestore: null, restoreOpen: false }),
    takeOwnRestore: (versionId) => {
      const own = get().ownRestore;
      if (own?.versionId !== versionId) return false;
      set({ ownRestore: own.answered ? null : { ...own, seen: true } });
      return true;
    },
    forgetOwnRestore: () => set({ ownRestore: null }),
    setShareOpen: (open) => set({ shareOpen: open }),
    setExportOpen: (open) =>
      set({ exportOpen: open, ...(open && { shareOpen: false }) }),
    startExportArea: () =>
      set({ exportAreaActive: true, exportOpen: false, shareOpen: false }),
    stopExportArea: () => set({ exportAreaActive: false }),
    startComment: (at) => set({ commentDraft: at, openThreadId: null }),
    openThread: (id) => set({ openThreadId: id, commentDraft: null }),
    closeComment: () => set({ commentDraft: null, openThreadId: null }),
    // Пока панель решённых открыта, их значки видны на холсте.
    toggleResolvedComments: () =>
      set((state) =>
        state.sidePanel === "resolved-comments"
          ? { sidePanel: null, ...commentClosed }
          : {
              sidePanel: "resolved-comments",
              ...previewClosed,
              ...commentClosed,
            },
      ),
    closeResolvedComments: () =>
      set((state) =>
        state.sidePanel === "resolved-comments"
          ? { sidePanel: null, ...commentClosed }
          : {},
      ),
  }));
}

const BoardUiContext = createContext<StoreApi<BoardUiState> | null>(null);

export function BoardUiProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createBoardUiStore);
  return <BoardUiContext value={store}>{children}</BoardUiContext>;
}

export function useBoardUiStore(): StoreApi<BoardUiState> {
  const store = use(BoardUiContext);
  if (!store) throw new Error("useBoardUi требует BoardUiProvider");
  return store;
}

export function useBoardUi<T>(select: (state: BoardUiState) => T): T {
  return useStore(useBoardUiStore(), select);
}
