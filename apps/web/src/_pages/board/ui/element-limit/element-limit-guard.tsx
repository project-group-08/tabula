"use client";

import { BOARD_ELEMENTS_MAX } from "@tabula/contracts/common";
import { useBoard } from "apeiro/react";
import { useEffect } from "react";

import { useToast } from "@/shared/ui/toast";

const NOTICE_INTERVAL_MS = 5000;

// Сервер отклонит правку сверх лимита, и вкладке придётся войти заново. Новые элементы
// сверх лимита не даём создать сразу; правка и удаление существующих работают.
export function ElementLimitGuard() {
  const board = useBoard();
  const toast = useToast();

  useEffect(() => {
    let noticedAt = -Infinity;
    return board.scene.addEditGuard((id, origin) => {
      if (origin === "remote" || origin === "load") return true;
      if (board.scene.has(id) || board.scene.size < BOARD_ELEMENTS_MAX) {
        return true;
      }
      const now = Date.now();
      if (now - noticedAt > NOTICE_INTERVAL_MS) {
        noticedAt = now;
        toast.add({
          variant: "error",
          title: "На доске слишком много элементов",
          description: `Можно не больше ${BOARD_ELEMENTS_MAX}. Удалите лишнее, чтобы добавить новое.`,
        });
      }
      return false;
    });
  }, [board, toast]);

  return null;
}
