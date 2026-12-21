"use client";

import type { BoardListItem } from "@tabula/contracts/http/boards";
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
} from "@tanstack/react-query";
import { SearchX } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  ApiRequestError,
  boardListQueryOptions,
  copyBoard,
  createBoard,
  moveBoardToTrash,
  restoreBoard,
  workspaceKeys,
} from "@/shared/api";
import { routes } from "@/shared/routes";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { useToast } from "@/shared/ui/toast";

import { useDebouncedValue } from "../lib/use-debounced-value";
import type { Filters } from "../model/filter";
import BoardsEmptyState from "./boards/boards-empty-state";
import BoardsGrid from "./boards/boards-grid";
import BoardsHeader from "./boards/boards-header";
import BoardsToolbar from "./boards/boards-toolbar";
import { RenameBoardDialog } from "./rename-board-dialog";

function isForbidden(error: unknown) {
  return error instanceof ApiRequestError && error.status === 403;
}

export function WorkspaceBoards({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();
  const toast = useToast();
  const [filters, setFilters] = useState<Filters>({
    search: "",
    filter: "all",
    changed: "any",
    sort: "updated",
  });
  const [renaming, setRenaming] = useState<BoardListItem>();
  const q = useDebouncedValue(filters.search.trim(), 300);
  const boards = useInfiniteQuery({
    ...boardListQueryOptions(workspaceId, {
      q: q || undefined,
      filter: filters.filter,
      sort: filters.sort,
      changed: filters.changed,
    }),
    placeholderData: keepPreviousData,
  });
  const items = boards.data?.pages.flatMap((page) => page.items) ?? [];
  const filtered =
    q !== "" || filters.filter !== "all" || filters.changed !== "any";

  const create = useMutation({
    mutationFn: (_: void, { client }) =>
      createBoard(client, workspaceId, {
        id: crypto.randomUUID(),
        title: "Без названия",
      }),
    onSuccess: (board, _, __, { client }) => {
      void client.invalidateQueries({
        queryKey: workspaceKeys.boards(workspaceId),
      });
      router.push(routes.board(board.id));
    },
    onError: (error) => {
      toast.add({
        variant: "error",
        title: isForbidden(error)
          ? "Нет прав на создание досок в этом пространстве"
          : "Не удалось создать доску",
      });
    },
  });

  const copy = useMutation({
    mutationFn: (board: BoardListItem, { client }) =>
      copyBoard(client, board.id, { id: crypto.randomUUID() }),
    onSuccess: (copied, _, __, { client }) => {
      void client.invalidateQueries({
        queryKey: workspaceKeys.boards(workspaceId),
      });
      toast.add({ variant: "success", title: `Создана «${copied.title}»` });
    },
    onError: () => {
      toast.add({ variant: "error", title: "Не удалось скопировать доску" });
    },
  });

  const restore = useMutation({
    mutationFn: (board: BoardListItem, { client }) =>
      restoreBoard(client, board.id),
    onSuccess: (_, __, ___, { client }) => {
      void client.invalidateQueries({
        queryKey: workspaceKeys.all(workspaceId),
      });
    },
    onError: () => {
      toast.add({ variant: "error", title: "Не удалось восстановить доску" });
    },
  });

  const remove = useMutation({
    mutationFn: (board: BoardListItem, { client }) =>
      moveBoardToTrash(client, board.id),
    onSuccess: (_, board, __, { client }) => {
      void client.invalidateQueries({
        queryKey: workspaceKeys.all(workspaceId),
      });
      toast.add({
        variant: "success",
        title: `«${board.title}» в корзине`,
        action: { label: "Вернуть", onClick: () => restore.mutate(board) },
      });
    },
    onError: (error) => {
      toast.add({
        variant: "error",
        title: isForbidden(error)
          ? "Удалить доску может только её владелец"
          : "Не удалось удалить доску",
      });
    },
  });

  function rename(board: BoardListItem) {
    if (board.role !== "owner") {
      toast.add({
        variant: "error",
        title: "Переименовать доску может только её владелец",
      });
      return;
    }
    setRenaming(board);
  }

  function moveToTrash(board: BoardListItem) {
    if (board.role !== "owner") {
      toast.add({
        variant: "error",
        title: "Удалить доску может только её владелец",
      });
      return;
    }
    remove.mutate(board);
  }

  const header = (
    <BoardsHeader
      actions={
        <>
          <Button variant="outline" disabled>
            Пригласить
          </Button>
          <Button
            variant="accent"
            loading={create.isPending}
            onClick={() => create.mutate()}
          >
            Создать доску
          </Button>
        </>
      }
    />
  );

  if (boards.isSuccess && items.length === 0 && !filtered) {
    return (
      <>
        <BoardsHeader />
        <BoardsEmptyState
          creating={create.isPending}
          onCreate={() => create.mutate()}
        />
      </>
    );
  }

  return (
    <>
      {header}
      <section
        aria-label="Доски пространства"
        aria-busy={boards.isFetching}
        className="flex flex-col gap-(--space-24)"
      >
        <BoardsToolbar filters={filters} setFilters={setFilters} />
        {boards.isError && !boards.data ? (
          <div className="flex flex-col items-start gap-4">
            <p role="alert" className="text-destructive text-sm">
              {boards.error instanceof ApiRequestError &&
              boards.error.status === 404
                ? "Пространство не найдено или у вас нет к нему доступа"
                : "Не удалось загрузить доски"}
            </p>
            <Button
              variant="outline"
              loading={boards.isFetching}
              onClick={() => void boards.refetch()}
            >
              Попробовать снова
            </Button>
          </div>
        ) : boards.isPending ? (
          <BoardsGrid loading />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<SearchX />}
            title="Ничего не найдено"
            description="Измените запрос или фильтр"
          />
        ) : (
          <BoardsGrid
            boards={items}
            onRename={rename}
            onCopy={(board) => copy.mutate(board)}
            onDelete={moveToTrash}
          />
        )}
        {boards.hasNextPage && (
          <Button
            variant="outline"
            className="self-center"
            loading={boards.isFetchingNextPage}
            onClick={() => void boards.fetchNextPage()}
          >
            Показать ещё
          </Button>
        )}
      </section>
      {renaming && (
        <RenameBoardDialog
          board={renaming}
          onClose={() => setRenaming(undefined)}
        />
      )}
    </>
  );
}
