import { useBoard, useBoardEvent, useBoardState } from "apeiro/react";
import { useCallback, useRef } from "react";

import { usePresenceStore } from "./presence";
import { personId } from "./presence-store";

// За кем следит камера: id человека, как в списке участников, его имя и цвет.
export type FollowedPeer = { id: string; name: string; color: string };

// Слежение ведёт движок (board.presence.following), а не стор интерфейса: его кончают и
// движения камеры, и уход участника. Хук перерисовывает только начало и конец слежения и
// смену имени, а не движение чужого курсора или вида.
export function useFollowedPeer(): FollowedPeer | null {
  return useBoardState((board) => {
    const clientId = board.presence.following;
    if (clientId === null) return null;
    const peer = board.presence.peers.find(
      (candidate) => candidate.clientId === clientId,
    );
    return peer
      ? {
          id: personId(peer.clientId, peer.user.id),
          name: peer.user.name,
          color: peer.user.color,
        }
      : null;
  });
}

// Следить за человеком id (null — перестать): камера показывает то же, что видит он.
export function useFollow(): (id: string | null) => void {
  const board = useBoard();
  const store = usePresenceStore();
  return useCallback(
    (id: string | null) => {
      if (id === null) {
        board.presence.follow(null);
        return;
      }
      const clientId = store.clientOf(id);
      if (clientId !== undefined) board.presence.follow(clientId);
    },
    [board, store],
  );
}

// Движок следит за вкладкой участника. Закрыл он её, а в другой вкладке остался — следим
// за другой, как будто человек просто пересел.
export function useFollowAcrossTabs() {
  const follow = useFollow();
  // За чьей вкладкой следим: к концу слежения её среди участников уже нет, и чья она,
  // иначе не узнать.
  const followed = useRef<{ clientId: number; id: string } | null>(null);

  useBoardEvent("follow", (board) => {
    const previous = followed.current;
    const { following, peers } = board.presence;
    const peer = peers.find((candidate) => candidate.clientId === following);
    followed.current = peer
      ? { clientId: peer.clientId, id: personId(peer.clientId, peer.user.id) }
      : null;
    // Слежение кончил уход вкладки, а не сам пользователь: её нет среди участников.
    if (
      following === null &&
      previous !== null &&
      !peers.some((candidate) => candidate.clientId === previous.clientId)
    ) {
      follow(previous.id);
    }
  });
}
