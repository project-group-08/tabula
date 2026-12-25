"use client";

import { useBoard, useHistory } from "apeiro/react";

import { UndoRedo } from "@/shared/ui/undo-redo";

import { useBoardUi } from "../../model/board-ui";

export const BoardUndoRedo = () => {
  const board = useBoard();
  const { canUndo, canRedo } = useHistory();
  const previewing = useBoardUi((state) => state.previewVersionId !== null);

  return (
    <UndoRedo
      className="absolute bottom-4 left-4 z-10"
      canUndo={canUndo && !previewing}
      canRedo={canRedo && !previewing}
      onUndo={() => board.history.undo()}
      onRedo={() => board.history.redo()}
    />
  );
};
