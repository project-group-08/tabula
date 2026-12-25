"use client";

import { Redo2, Undo2 } from "lucide-react";
import { twMerge } from "tailwind-merge";

import { IconButton } from "../icon-button";
import { Tooltip } from "../tooltip";

export type UndoRedoProps = {
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  className?: string;
};

export const UndoRedo = ({
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  className,
}: UndoRedoProps) => {
  return (
    <fieldset
      aria-label="История изменений"
      className={twMerge(
        "border-border bg-background text-foreground m-0 box-border inline-flex items-center gap-[8px] rounded-[var(--radius-md)] border p-[3px]",
        className,
      )}
    >
      <Tooltip label="Отменить">
        <IconButton
          aria-label="Отменить"
          className="text-foreground size-[36px]"
          disabled={!canUndo}
          onClick={onUndo}
        >
          <Undo2 size={16} strokeWidth={2} />
        </IconButton>
      </Tooltip>
      <Tooltip label="Повторить">
        <IconButton
          aria-label="Повторить"
          className="text-foreground size-[36px]"
          disabled={!canRedo}
          onClick={onRedo}
        >
          <Redo2 size={16} strokeWidth={2} />
        </IconButton>
      </Tooltip>
    </fieldset>
  );
};
