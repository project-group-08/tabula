"use client";

import type { WorkspaceBoardTrash } from "@tabula/contracts/http/boards";
import { useMutation, useQuery } from "@tanstack/react-query";
import { LoaderCircle, Trash2, Undo2 } from "lucide-react";
import { useState } from "react";

import {
  ApiRequestError,
  boardTrashQueryOptions,
  restoreBoard,
  workspaceKeys,
} from "@/shared/api";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { IconButton } from "@/shared/ui/icon-button";
import { PageHeader } from "@/shared/ui/page-header";
import { Skeleton } from "@/shared/ui/skeleton";
import { TableHeader } from "@/shared/ui/table-header";
import { useToast } from "@/shared/ui/toast";
import { Tooltip } from "@/shared/ui/tooltip";
import { TrashRow } from "@/shared/ui/trash-row";

import { formatDeletedAt } from "../lib/format-deleted-at";
import { DeleteBoardDialog } from "./delete-board-dialog";

type TrashedBoard = WorkspaceBoardTrash["boards"][number];

function TrashSkeleton() {
  return (
    <output
      aria-label="Загрузка корзины"
      className="flex flex-col divide-y divide-(--color-divider)"
    >
      {Array.from({ length: 4 }, (_, index) => (
        <span
          key={index}
          className="flex h-[56px] items-center gap-(--space-16) px-(--space-16)"
        >
          <span className="min-w-0 flex-1">
            <Skeleton className="h-[14px] w-full max-w-[240px]" />
          </span>
          <span className="hidden w-[183px] @min-[720px]:block">
            <Skeleton className="h-[14px] w-[112px]" />
          </span>
          <span className="hidden w-[128px] justify-end gap-(--space-4) @min-[720px]:flex">
            <Skeleton className="size-[32px] rounded-[var(--radius-sm)]" />
            <Skeleton className="size-[32px] rounded-[var(--radius-sm)]" />
          </span>
        </span>
      ))}
    </output>
  );
}

export function TrashList({ workspaceId }: { workspaceId: string }) {
  const toast = useToast();
  const trash = useQuery(boardTrashQueryOptions(workspaceId));
  const [deleting, setDeleting] = useState<TrashedBoard>();
  const restore = useMutation({
    mutationFn: (board: TrashedBoard, { client }) =>
      restoreBoard(client, board.id),
    onSuccess: (board, _, __, { client }) => {
      void client.invalidateQueries({
        queryKey: workspaceKeys.all(workspaceId),
      });
      toast.add({
        variant: "success",
        title: `«${board.title}» восстановлена`,
      });
    },
    onError: (error) => {
      toast.add({
        variant: "error",
        title:
          error instanceof ApiRequestError && error.status === 403
            ? "Восстановить доску может только её владелец"
            : "Не удалось восстановить доску",
      });
    },
  });

  return (
    <>
      <PageHeader title="Корзина" />
      {trash.isError ? (
        <section className="flex flex-col items-start gap-4">
          <p role="alert" className="text-destructive text-sm">
            Не удалось загрузить корзину
          </p>
          <Button
            variant="outline"
            loading={trash.isFetching}
            onClick={() => void trash.refetch()}
          >
            Попробовать снова
          </Button>
        </section>
      ) : trash.data?.length === 0 ? (
        <section className="border-border flex min-h-0 min-w-0 flex-1 items-center justify-center rounded-[var(--radius-lg)] border border-dashed bg-(--color-surface)">
          <EmptyState
            icon={<Trash2 />}
            title="Корзина пуста"
            description="Сюда попадают удалённые доски пространства"
          />
        </section>
      ) : (
        <section
          aria-label="Удалённые доски"
          aria-busy={trash.isPending}
          className="border-border bg-background @container flex w-full min-w-0 flex-col overflow-hidden rounded-[var(--radius-lg)] border"
        >
          <div className="hidden min-h-[40px] items-center border-b border-(--color-divider) @min-[720px]:flex">
            <TableHeader
              kind="trash"
              labels={{ name: "Название", deletedAt: "Удалена" }}
            />
          </div>
          {trash.isPending ? (
            <TrashSkeleton />
          ) : (
            <ul className="flex flex-col divide-y divide-(--color-divider)">
              {trash.data.map((board) => (
                <li key={board.id}>
                  <TrashRow
                    name={board.title}
                    deletedAt={formatDeletedAt(new Date(board.deletedAt))}
                    restoreAction={
                      <div className="flex items-center gap-(--space-4)">
                        <Tooltip label="Восстановить">
                          <IconButton
                            aria-label={`Восстановить «${board.title}»`}
                            aria-busy={
                              restore.isPending &&
                              restore.variables.id === board.id
                            }
                            className="text-foreground"
                            disabled={
                              restore.isPending &&
                              restore.variables.id === board.id
                            }
                            onClick={() => restore.mutate(board)}
                          >
                            {restore.isPending &&
                            restore.variables.id === board.id ? (
                              <LoaderCircle
                                strokeWidth={1.5}
                                className="animate-spin motion-reduce:animate-none"
                              />
                            ) : (
                              <Undo2 strokeWidth={1.5} />
                            )}
                          </IconButton>
                        </Tooltip>
                        <Tooltip label="Удалить навсегда">
                          <IconButton
                            aria-label={`Удалить «${board.title}» навсегда`}
                            className="text-destructive"
                            disabled={
                              restore.isPending &&
                              restore.variables.id === board.id
                            }
                            onClick={() => setDeleting(board)}
                          >
                            <Trash2 strokeWidth={1.5} />
                          </IconButton>
                        </Tooltip>
                      </div>
                    }
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {deleting && (
        <DeleteBoardDialog
          workspaceId={workspaceId}
          board={deleting}
          onClose={() => setDeleting(undefined)}
        />
      )}
    </>
  );
}
