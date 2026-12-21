"use client";

import type { WorkspaceBoardTrash } from "@tabula/contracts/http/boards";
import { useMutation } from "@tanstack/react-query";

import {
  ApiRequestError,
  boardTrashQueryOptions,
  deleteBoardPermanently,
  workspaceKeys,
} from "@/shared/api";
import { Button } from "@/shared/ui/button";
import { Dialog, DialogContent } from "@/shared/ui/dialog";
import { useToast } from "@/shared/ui/toast";

type TrashedBoard = WorkspaceBoardTrash["boards"][number];

function failureText(error: Error) {
  if (error instanceof ApiRequestError && error.status === 403) {
    return "Удалить доску навсегда может только её владелец";
  }
  if (error instanceof ApiRequestError && error.status === 409) {
    return "Доску уже восстановили из корзины";
  }
  if (error instanceof ApiRequestError && error.status === 404) {
    return "Доска недоступна: возможно, у вас больше нет к ней доступа";
  }
  return "Не удалось удалить доску. Попробуйте ещё раз.";
}

export function DeleteBoardDialog({
  workspaceId,
  board,
  onClose,
}: {
  workspaceId: string;
  board: TrashedBoard;
  onClose: () => void;
}) {
  const toast = useToast();
  const remove = useMutation({
    mutationFn: async (_: void, { client }) => {
      try {
        await deleteBoardPermanently(client, board.id);
      } catch (error) {
        if (!(error instanceof ApiRequestError && error.status === 404)) {
          throw error;
        }
        await client.cancelQueries({
          queryKey: workspaceKeys.trash(workspaceId),
        });
        const trash = await client.fetchQuery({
          ...boardTrashQueryOptions(workspaceId),
          staleTime: 0,
        });
        if (trash.some(({ id }) => id === board.id)) {
          throw error;
        }
      }
    },
    onSuccess: (_, __, ___, { client }) => {
      void client.invalidateQueries({
        queryKey: workspaceKeys.all(workspaceId),
      });
      toast.add({
        variant: "success",
        title: `«${board.title}» удалена навсегда`,
      });
      onClose();
    },
    onError: (error, _, __, { client }) => {
      if (error instanceof ApiRequestError && error.status === 409) {
        void client.invalidateQueries({
          queryKey: workspaceKeys.all(workspaceId),
        });
      }
    },
  });

  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (open) return;
        if (remove.isPending) details.cancel();
        else onClose();
      }}
    >
      <DialogContent
        title={`Удалить «${board.title}» навсегда?`}
        description="Доска, её версии и комментарии удалятся без возможности восстановления."
        showClose={!remove.isPending}
      >
        <div className="flex flex-col gap-(--space-20)">
          {remove.isError && (
            <p role="alert" className="text-destructive text-sm">
              {failureText(remove.error)}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-(--space-8)">
            <Button
              variant="outline"
              disabled={remove.isPending}
              onClick={onClose}
            >
              Отмена
            </Button>
            <Button
              variant="destructive"
              loading={remove.isPending}
              onClick={() => remove.mutate()}
            >
              Удалить навсегда
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
