"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import {
  ApiRequestError,
  boardQueryOptions,
  boardVersionsQueryOptions,
  commentThreadsQueryOptions,
} from "@/shared/api";
import { useToast } from "@/shared/ui/toast";
import { TooltipProvider } from "@/shared/ui/tooltip";

import { useBoardEvents } from "../api/board-events";
import { BoardUiProvider } from "../model/board-ui";
import type { CanvasState } from "./board-canvas";
import type { BoardProgress } from "./board-loading";
import { BoardLoadError } from "./board-message";
import { LiveBoard } from "./live-board";

type BoardProps = {
  boardId: string;
  onProgress: (progress: BoardProgress) => void;
};

export const Board = ({ boardId, onProgress }: BoardProps) => (
  <BoardUiProvider>
    <BoardLoader boardId={boardId} onProgress={onProgress} />
  </BoardUiProvider>
);

// Название и роль приходят по REST; пока их нет, живую доску не открываем.
const BoardLoader = ({ boardId, onProgress }: BoardProps) => {
  const board = useQuery(boardQueryOptions(boardId));
  const loaded = board.data !== undefined;
  const comments = useQuery({
    ...commentThreadsQueryOptions(boardId),
    enabled: loaded,
  });
  const versions = useInfiniteQuery({
    ...boardVersionsQueryOptions(boardId),
    enabled: loaded,
  });
  const [canvas, setCanvas] = useState<CanvasState>("loading");
  const toast = useToast();
  useBoardEvents(boardId);

  const denied =
    board.error instanceof ApiRequestError &&
    [401, 403, 404].includes(board.error.status);
  const closed = board.isError && (!loaded || denied);
  const stale = board.isError && !closed;

  useEffect(() => {
    if (stale) {
      toast.add({
        variant: "error",
        title: "Не удалось обновить данные доски",
      });
    }
  }, [stale, toast]);

  const steps = [
    loaded,
    canvas === "ready",
    !comments.isPending,
    !versions.isPending,
  ];
  const percent = Math.round(
    (steps.filter(Boolean).length / steps.length) * 100,
  );
  const failed = closed || canvas === "failed";

  useEffect(() => {
    onProgress({ percent, failed });
  }, [onProgress, percent, failed]);

  if (closed) {
    return (
      <BoardLoadError
        error={board.error}
        onRetry={() => void board.refetch()}
      />
    );
  }
  if (!board.data) return null;

  return (
    <div className="h-full w-full" inert={!failed && percent < 100}>
      <TooltipProvider>
        <LiveBoard
          boardId={boardId}
          title={board.data.title}
          role={board.data.role}
          onCanvasChange={setCanvas}
        />
      </TooltipProvider>
    </div>
  );
};
