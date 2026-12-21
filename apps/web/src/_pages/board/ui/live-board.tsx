"use client";

import { canEditBoard, type BoardRole } from "@tabula/contracts/common";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";

import { authSessionQueryOptions, refreshSession } from "@/shared/api";

import {
  BoardSessionProvider,
  type BoardSession,
} from "../model/board-session";
import { useLiveDocument } from "../model/live-document";
import { PresenceProvider } from "../model/presence";
import { BoardCanvas, type CanvasState } from "./board-canvas";
import { HistoryPanel } from "./history/history-panel";
import { VersionPreview } from "./history/version-preview";

type LiveBoardProps = {
  boardId: string;
  title: string;
  role: BoardRole;
  onCanvasChange: (state: CanvasState) => void;
};

// Открытая доска: живой документ, присутствие и сессия участника для всех блоков.
export const LiveBoard = ({
  boardId,
  title,
  role,
  onCanvasChange,
}: LiveBoardProps) => {
  const auth = useQuery(authSessionQueryOptions());
  const name = auth.data?.username ?? "Участник";
  const userId = auth.data?.userId ?? null;
  const [live, reopen] = useLiveDocument();
  const [reconnecting, setReconnecting] = useState(false);
  const session = useMemo<BoardSession>(
    () => ({
      boardId,
      role,
      readOnly: !canEditBoard(role),
      user: { id: userId, name },
    }),
    [boardId, role, userId, name],
  );

  useEffect(() => {
    live.presence.setSelf({ userId, name, role });
  }, [live, userId, name, role]);

  // Сокет мог отказать из-за истёкшей сессии: обновляем её и входим с новым документом.
  const retry = () => {
    setReconnecting(true);
    void refreshSession()
      .catch(() => undefined)
      .then(() => {
        setReconnecting(false);
        reopen();
      });
  };

  return (
    <BoardSessionProvider value={session}>
      <PresenceProvider store={live.presence}>
        <div className="relative h-full w-full" inert={reconnecting}>
          <BoardCanvas
            key={live.attempt}
            live={live}
            title={title}
            onRetry={retry}
            onCanvasChange={onCanvasChange}
          />
          <VersionPreview />
          <HistoryPanel />
        </div>
      </PresenceProvider>
    </BoardSessionProvider>
  );
};
