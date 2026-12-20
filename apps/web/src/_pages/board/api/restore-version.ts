import { useMutation } from "@tanstack/react-query";

import { ApiRequestError, restoreBoardVersion } from "@/shared/api";
import { useToast } from "@/shared/ui/toast";

import { versionRestoredMessage } from "../lib/version-messages";
import { useBoardUiStore } from "../model/board-ui";

export function useRestoreVersion(
  boardId: string,
  versionId: string,
  createdAt: Date,
) {
  const store = useBoardUiStore();
  const toast = useToast();
  const succeeded = () => {
    store.getState().restoreSucceeded();
    toast.add({
      variant: "success",
      ...versionRestoredMessage(createdAt, null),
    });
  };

  return useMutation({
    mutationFn: () => restoreBoardVersion(boardId, versionId),
    // Сервер рассылает событие о восстановлении раньше, чем отвечает на запрос:
    // отмечаем своё восстановление до отправки, иначе уведомление покажется дважды.
    onMutate: () => store.getState().startRestore(versionId),
    onSuccess: succeeded,
    onError: (error) => {
      if (store.getState().ownRestore?.seen) {
        succeeded();
        return;
      }
      store.getState().restoreFailed();
      toast.add({
        variant: "error",
        ...(error instanceof ApiRequestError
          ? {
              title: "Не удалось восстановить версию",
              description: "Доска не изменилась. Попробуйте ещё раз.",
            }
          : {
              title: "Не удалось узнать, восстановилась ли версия",
              description: "Проверьте доску и историю версий.",
            }),
      });
    },
  });
}
