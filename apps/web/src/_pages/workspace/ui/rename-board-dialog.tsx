import { zodResolver } from "@hookform/resolvers/zod";
import {
  UpdateBoardSchema,
  type BoardListItem,
  type UpdateBoard,
} from "@tabula/contracts/http/boards";
import { useMutation } from "@tanstack/react-query";
import { useRef } from "react";
import { useForm } from "react-hook-form";

import { boardKeys, renameBoard, workspaceKeys } from "@/shared/api";
import { Button } from "@/shared/ui/button";
import { Dialog, DialogContent } from "@/shared/ui/dialog";
import { Field } from "@/shared/ui/field";
import { Input } from "@/shared/ui/input";

export function RenameBoardDialog({
  board,
  onClose,
}: {
  board: BoardListItem;
  onClose: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<UpdateBoard>({
    resolver: zodResolver(UpdateBoardSchema),
    defaultValues: { title: board.title },
  });
  const save = useMutation({
    mutationFn: (body: UpdateBoard, { client }) =>
      renameBoard(client, board.id, body),
    onSuccess: async (_, __, ___, { client }) => {
      await Promise.all([
        client.invalidateQueries({
          queryKey: workspaceKeys.boards(board.workspaceId),
        }),
        client.invalidateQueries({ queryKey: boardKeys.detail(board.id) }),
      ]);
      onClose();
    },
  });
  const { ref, ...titleField } = register("title");

  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (open) return;
        if (save.isPending) details.cancel();
        else onClose();
      }}
    >
      <DialogContent
        title="Переименовать доску"
        initialFocus={inputRef}
        showClose={!save.isPending}
      >
        <form
          className="flex flex-col gap-[var(--space-20)]"
          noValidate
          onSubmit={(event) =>
            void handleSubmit((body) => save.mutate(body))(event)
          }
        >
          <Field
            label="Название"
            error={errors.title && "Введите название до 255 символов"}
          >
            {(control) => (
              <Input
                {...control}
                {...titleField}
                ref={(input) => {
                  inputRef.current = input;
                  ref(input);
                }}
                readOnly={save.isPending}
              />
            )}
          </Field>
          {save.isError && (
            <p role="alert" className="text-destructive text-sm">
              Не удалось переименовать доску. Попробуйте ещё раз.
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-[var(--space-8)]">
            <Button
              variant="outline"
              disabled={save.isPending}
              onClick={onClose}
            >
              Отмена
            </Button>
            <Button type="submit" variant="accent" loading={save.isPending}>
              Сохранить
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
