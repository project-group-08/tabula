import type { BoardVersionRestored } from "@tabula/contracts/ws";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import {
  boardKeys,
  cacheCommentThread,
  forgetCommentThread,
  subscribeBoardEvents,
  type BoardEventHandlers,
} from "@/shared/api";
import { useToast } from "@/shared/ui/toast";

import { versionRestoredMessage } from "../lib/version-messages";
import { useBoardUiStore } from "../model/board-ui";

// События канала только обновляют кэш TanStack Query: своих копий данных доски нет.
export function boardEventHandlers(
  client: QueryClient,
  boardId: string,
  onRestored: (message: BoardVersionRestored) => void = () => undefined,
): BoardEventHandlers {
  const board = boardKeys.detail(boardId);
  // Доску перечитываем точечно: комментарии и версии от этого не меняются.
  const refetchBoard = () =>
    void client.invalidateQueries({ queryKey: board, exact: true });
  const refetchVersions = () =>
    void client.invalidateQueries({ queryKey: boardKeys.versions(boardId) });
  return {
    onMetaChanged: ({ title }) => {
      client.setQueryData(board, (data) => data && { ...data, title });
    },
    onAccessChanged: ({ role }) => {
      if (role) {
        client.setQueryData(board, (data) => data && { ...data, role });
      } else {
        // Доступ отозван: сервер ответит на запрос доски 404, как на чужую, и страница
        // закроет доску.
        refetchBoard();
      }
    },
    onSubscribeDenied: refetchBoard,
    onVersionCreated: refetchVersions,
    onVersionRestored: (message) => {
      refetchVersions();
      onRestored(message);
    },
    onCommentChanged: ({ thread }) => cacheCommentThread(client, thread),
    onCommentDeleted: ({ threadId }) =>
      forgetCommentThread(client, boardId, threadId),
    // Пока сокет входил в канал, события могли пройти мимо: перечитываем данные доски.
    onSubscribed: () => {
      refetchBoard();
      refetchVersions();
      void client.invalidateQueries({ queryKey: boardKeys.comments(boardId) });
    },
  };
}

export function useBoardEvents(boardId: string) {
  const client = useQueryClient();
  const store = useBoardUiStore();
  const toast = useToast();

  useEffect(() => {
    const onRestored = ({
      versionId,
      versionCreatedAt,
      restoredBy,
    }: BoardVersionRestored) => {
      // Своё восстановление показывает уведомлением сам запрос.
      if (store.getState().takeOwnRestore(versionId)) return;
      // Чужое восстановление меняет доску под руками: просмотр старой версии закрываем.
      store.getState().closeHistory();
      toast.add({
        variant: "success",
        ...versionRestoredMessage(new Date(versionCreatedAt), restoredBy.name),
      });
    };
    const handlers = boardEventHandlers(client, boardId, onRestored);
    return subscribeBoardEvents(boardId, {
      ...handlers,
      onSubscribed: () => {
        handlers.onSubscribed?.();
        store.getState().forgetOwnRestore();
      },
    });
  }, [client, boardId, store, toast]);
}
