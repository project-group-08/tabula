import type { Board } from "@tabula/contracts/http/boards";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { boardKeys, renameBoard } from "@/shared/api";
import { useToast } from "@/shared/ui/toast";

export function useRenameBoard(boardId: string) {
  const client = useQueryClient();
  const toast = useToast();
  const key = boardKeys.detail(boardId);

  return useMutation({
    mutationFn: (title: string) => renameBoard(client, boardId, { title }),
    // Новое название видно сразу; при ошибке вернём прежнее.
    onMutate: (title) => {
      const previous = client.getQueryData<Board>(key)?.title;
      client.setQueryData<Board>(key, (data) => data && { ...data, title });
      return { previous };
    },
    onError: (_error, title, context) => {
      const previous = context?.previous;
      if (previous !== undefined) {
        client.setQueryData<Board>(
          key,
          (data) =>
            data &&
            (data.title === title ? { ...data, title: previous } : data),
        );
      }
      toast.add({
        variant: "error",
        title: "Не удалось переименовать доску",
        description: "Название осталось прежним. Попробуйте ещё раз.",
      });
    },
    onSettled: () => client.invalidateQueries({ queryKey: key, exact: true }),
  });
}
