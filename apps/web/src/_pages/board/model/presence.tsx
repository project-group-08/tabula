"use client";

import {
  createContext,
  use,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import type { EditLock, PresencePeer, PresenceStore } from "./presence-store";

const PresenceContext = createContext<PresenceStore | null>(null);

export function PresenceProvider({
  store,
  children,
}: {
  store: PresenceStore;
  children: ReactNode;
}) {
  return <PresenceContext value={store}>{children}</PresenceContext>;
}

export function usePresenceStore() {
  const store = use(PresenceContext);
  if (!store) throw new Error("Присутствие требует PresenceProvider");
  return store;
}

const NO_PEERS: readonly PresencePeer[] = [];

export function usePresencePeers(): readonly PresencePeer[] {
  const store = usePresenceStore();
  return useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    () => NO_PEERS,
  );
}

const NO_LOCKS: readonly EditLock[] = [];

export function useEditLocks(): readonly EditLock[] {
  const store = usePresenceStore();
  return useSyncExternalStore(store.subscribe, store.getLocks, () => NO_LOCKS);
}
