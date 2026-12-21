"use client";

import { Board as ApeiroBoard, type CollaborationStatus } from "apeiro/react";
import { socketIO } from "apeiro/socket.io";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useTheme } from "@/shared/lib/theme";
import { useToast } from "@/shared/ui/toast";

import "apeiro/styles.css";

import { createBoardUploader } from "../api/board-uploader";
import { boardConfig } from "../config/board";
import { useBoardSession } from "../model/board-session";
import { useBoardUi } from "../model/board-ui";
import type { LiveDocument } from "../model/live-document";
import { BoardConnectError, BoardMessage } from "./board-message";
import { BoardToolbar } from "./bottom-bar/board-toolbar";
import { BoardUndoRedo } from "./bottom-bar/board-undo-redo";
import { BoardZoom } from "./bottom-bar/board-zoom";
import { CommentsLayer } from "./comments/comments-layer";
import { ResolvedCommentsPanel } from "./comments/resolved-comments-panel";
import { DeletionNotice } from "./conflict/deletion-notice";
import { EditLocks } from "./conflict/edit-locks";
import { ConnectionToasts } from "./connection/connection";
import { ElementLimitGuard } from "./element-limit/element-limit-guard";
import { ExportArea } from "./export/export-area";
import { ExportDialog } from "./export/export-dialog";
import { FollowPeer } from "./presence/follow-peer";
import { SelectionPanel } from "./selection-panel/selection-panel";
import { TextPanel } from "./text-panel/text-panel";
import { BoardTopBar } from "./top-bar/board-top-bar";

export type CanvasState = "loading" | "ready" | "failed";

type BoardCanvasProps = {
  live: LiveDocument;
  title: string;
  onRetry: () => void;
  onCanvasChange: (state: CanvasState) => void;
};

const CanvasFailed = ({
  onCanvasChange,
  children,
}: {
  onCanvasChange: (state: CanvasState) => void;
  children: ReactNode;
}) => {
  useEffect(() => {
    onCanvasChange("failed");
  }, [onCanvasChange]);
  return children;
};

function useConnectionStatus(onRetry: () => void) {
  const toast = useToast();
  const [status, setStatus] = useState<CollaborationStatus>("connecting");
  const synced = useRef(false);

  const onStatusChange = (next: CollaborationStatus, error: Error | null) => {
    setStatus(next);
    if (next === "connected") {
      synced.current = true;
      return;
    }
    // После входа ошибка значит, что сервер отклонил правку или закрыл доску. Движок
    // тогда не переподключается, а копия документа могла разойтись с сервером: входим
    // заново с новым документом и без стека отмены. Ошибку первого входа показывает
    // errorFallback с кнопкой повтора.
    if (next === "error" && synced.current) {
      synced.current = false;
      toast.add({
        variant: "error",
        title: "Переподключаемся к доске",
        description: error?.message,
      });
      onRetry();
    }
  };

  return { status, onStatusChange };
}

// Живая доска: движок с документом и присутствием и всё, что рисуется поверх холста.
export const BoardCanvas = ({
  live,
  title,
  onRetry,
  onCanvasChange,
}: BoardCanvasProps) => {
  const { boardId, readOnly, user } = useBoardSession();
  const { theme } = useTheme();
  const startComment = useBoardUi((state) => state.startComment);
  const previewing = useBoardUi((state) => state.previewVersionId !== null);
  const toast = useToast();
  const { status, onStatusChange } = useConnectionStatus(onRetry);
  const upload = useMemo(
    () =>
      createBoardUploader(boardId, (message) =>
        toast.add({ variant: "error", title: message }),
      ),
    [boardId, toast],
  );

  return (
    <ApeiroBoard
      className="relative h-full w-full"
      config={{
        ...boardConfig,
        theme,
        readOnly: readOnly || previewing,
        onComment: startComment,
        upload,
        onReady: () => onCanvasChange("ready"),
      }}
      // В production минификатор встраивает фабрику неявного адаптера Apeiro
      // в рендер. Её ссылка входит в ключ и заставляет доску подключаться заново.
      collaboration={socketIO({
        url: "/",
        roomId: boardId,
        document: live.document,
        awareness: live.awareness,
        // Имя, цвет и роль, которые видят другие, сервер подписывает по сессии.
        user: { name: user.name, color: "#2563eb" },
        onStatusChange,
      })}
      fallback={<BoardMessage>Подключаемся к доске…</BoardMessage>}
      errorFallback={
        <CanvasFailed onCanvasChange={onCanvasChange}>
          <BoardMessage>
            <BoardConnectError
              title="Не удалось подключиться к доске"
              onRetry={onRetry}
            />
          </BoardMessage>
        </CanvasFailed>
      }
    >
      <CommentsLayer />
      <ResolvedCommentsPanel />
      <EditLocks />
      <FollowPeer />
      {!readOnly && <DeletionNotice />}
      {!readOnly && <ElementLimitGuard />}
      <SelectionPanel />
      <TextPanel />
      <ExportArea title={title} />
      <ExportDialog title={title} />
      <ConnectionToasts status={status} />
      <BoardTopBar title={title} status={status} />
      {!readOnly && <BoardUndoRedo />}
      <BoardToolbar />
      <BoardZoom />
    </ApeiroBoard>
  );
};
