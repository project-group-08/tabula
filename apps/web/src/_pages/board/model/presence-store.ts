import type { BoardRole } from "@tabula/contracts/common";
import {
  BOARD_PRESENCE_FIELD_PREFIX,
  BoardPresenceUserSchema,
  presenceColor,
  type BoardPresenceUser,
} from "@tabula/contracts/ws";
import type { Awareness } from "y-protocols/awareness";

import { nameInitial } from "../lib/name-initial";

export type PresencePeer = {
  id: string;
  name: string;
  fallback: string;
  color: string;
  role: BoardRole | null;
  isCurrentUser: boolean;
};

type Self = { userId: number | null; name: string; role: BoardRole };

type PeerState = {
  user: BoardPresenceUser;
  selection: readonly string[];
};

// Чужое выделение: элемент сейчас правит другой участник. peerId один на человека,
// даже если он открыл доску в нескольких вкладках.
export type EditLock = {
  elementId: string;
  peerId: string;
  name: string;
  color: string;
};

type AwarenessChanges = {
  added: number[];
  updated: number[];
  removed: number[];
};

// Apeiro кладёт присутствие в поля apeiro:<имя>; пользователя в них подписал сервер
// той же схемой из contracts.
function readPeer(state: Record<string, unknown>): PeerState | null {
  for (const [field, value] of Object.entries(state)) {
    if (!field.startsWith(BOARD_PRESENCE_FIELD_PREFIX) || !isRecord(value)) {
      continue;
    }
    const user = BoardPresenceUserSchema.safeParse(value.user);
    if (!user.success) continue;
    return {
      user: user.data,
      selection: Array.isArray(value.selection)
        ? value.selection.filter((id): id is string => typeof id === "string")
        : [],
    };
  }
  return null;
}

// Один человек в нескольких вкладках — один участник: ключ по id пользователя, который
// подписал сервер. Так же ключуем участников движка (board.presence.peers).
export function personId(clientId: number, userId: string | undefined) {
  return userId || `client:${clientId}`;
}

// Цвет своего курсора лежит в своём же состоянии: сервер своё присутствие не возвращает.
function ownColor(state: Record<string, unknown> | undefined) {
  for (const [field, value] of Object.entries(state ?? {})) {
    if (!field.startsWith(BOARD_PRESENCE_FIELD_PREFIX) || !isRecord(value)) {
      continue;
    }
    const user = value.user;
    if (isRecord(user) && typeof user.color === "string") return user.color;
  }
  return "";
}

// Всё, что видно в списке участников и замках, кроме курсора.
function slowKey(peer: PeerState | null) {
  if (!peer) return "";
  const { id, name, color, role } = peer.user;
  return [id, name, color, role, ...peer.selection].join("\u0000");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export type PresenceStore = ReturnType<typeof createPresenceStore>;

// Стор вне React для списка участников и замков: в отличие от board.presence движка, в нём
// роль, которую подписал сервер, и сам пользователь. Курсоры меняют Awareness десятки раз
// в секунду, а список меняется, только когда кто-то пришёл, ушёл, сменил имя, роль или
// выделение. Движение чужого курсора стоит одного сравнения строк и не вызывает ни одной
// перерисовки React.
export function createPresenceStore(awareness: Awareness) {
  let self: Self = { userId: null, name: "", role: "viewer" };
  let snapshot: readonly PresencePeer[] = [];
  let signature = "";
  let locks: readonly EditLock[] = [];
  let locksSignature = "";
  const listeners = new Set<() => void>();
  // clientID -> медленные данные участника на прошлом пересчёте.
  const known = new Map<number, string>();

  const compute = () => {
    const peers = new Map<string, PresencePeer>();
    const nextLocks = new Map<string, EditLock>();
    const selfKey = self.userId === null ? null : String(self.userId);
    const states = awareness.getStates();
    // Своё присутствие сервер не возвращает: себя показываем по сессии, даже до
    // первой синхронизации.
    peers.set("self", {
      id: selfKey ?? "self",
      name: self.name,
      fallback: nameInitial(self.name),
      // Цвет постоянный для человека: известен по сессии ещё до синхронизации.
      color:
        self.userId === null
          ? ownColor(states.get(awareness.clientID))
          : presenceColor(self.userId),
      role: self.role,
      isCurrentUser: true,
    });
    for (const [clientId, state] of states) {
      if (clientId === awareness.clientID) continue;
      const peer = readPeer(state);
      // Своя же другая вкладка — тоже «я».
      if (!peer || peer.user.id === selfKey) continue;
      const id = personId(clientId, peer.user.id);
      for (const elementId of peer.selection) {
        nextLocks.set(elementId, {
          elementId,
          peerId: id,
          name: peer.user.name,
          color: peer.user.color,
        });
      }
      // Несколько вкладок одного участника — один человек в списке.
      peers.set(id, {
        id,
        name: peer.user.name,
        fallback: nameInitial(peer.user.name),
        color: peer.user.color,
        role: peer.user.role,
        isCurrentUser: false,
      });
    }
    const next = [...peers.values()].sort(
      (a, b) =>
        Number(b.isCurrentUser) - Number(a.isCurrentUser) ||
        a.name.localeCompare(b.name, "ru"),
    );
    // Снимки меняем, только когда изменилось содержимое: подписчики сравнивают по ссылке.
    let changed = false;
    const nextSignature = JSON.stringify(next);
    if (nextSignature !== signature) {
      signature = nextSignature;
      snapshot = next;
      changed = true;
    }
    const lockList = [...nextLocks.values()];
    const nextLocksSignature = JSON.stringify(lockList);
    if (nextLocksSignature !== locksSignature) {
      locksSignature = nextLocksSignature;
      locks = lockList;
      changed = true;
    }
    if (!changed) return;
    for (const listener of listeners) listener();
  };

  const onChange = ({ added, updated, removed }: AwarenessChanges) => {
    let dirty = removed.length > 0;
    for (const clientId of removed) known.delete(clientId);
    for (const clientId of [...added, ...updated]) {
      const state = awareness.getStates().get(clientId);
      const key =
        clientId === awareness.clientID
          ? ownColor(state)
          : slowKey(state ? readPeer(state) : null);
      if (known.get(clientId) !== key) {
        known.set(clientId, key);
        dirty = true;
      }
    }
    if (dirty) compute();
  };

  awareness.on("change", onChange);

  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    getLocks: () => locks,
    setSelf: (next: Self) => {
      self = next;
      compute();
    },
    // Вкладка человека id, которая менялась последней: за ней и следим. Движок следит за
    // вкладкой (clientId), а в списке участников человек один на все свои вкладки.
    clientOf: (id: string): number | undefined => {
      let latest: number | undefined;
      let latestAt = Number.NEGATIVE_INFINITY;
      for (const [clientId, state] of awareness.getStates()) {
        if (clientId === awareness.clientID) continue;
        const peer = readPeer(state);
        if (!peer || personId(clientId, peer.user.id) !== id) continue;
        const updatedAt = awareness.meta.get(clientId)?.lastUpdated ?? 0;
        if (updatedAt > latestAt) {
          latest = clientId;
          latestAt = updatedAt;
        }
      }
      return latest;
    },
    destroy: () => {
      awareness.off("change", onChange);
      listeners.clear();
    },
  };
}
