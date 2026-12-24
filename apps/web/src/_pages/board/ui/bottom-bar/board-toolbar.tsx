"use client";

import { useBoard, useTool } from "apeiro/react";
import { Lock } from "lucide-react";
import { useRef } from "react";

import { Toolbar } from "@/shared/ui/toolbar";

import {
  isMediaKind,
  mediaAccept,
  toolbarFor,
  type ToolbarValue,
} from "../../config/tools";
import { useBoardSession } from "../../model/board-session";
import { useBoardUi } from "../../model/board-ui";

export const BoardToolbar = () => {
  const board = useBoard();
  const tool = useTool();
  const { readOnly } = useBoardSession();
  const previewing = useBoardUi((state) => state.previewVersionId !== null);
  const input = useRef<HTMLInputElement>(null);

  const selectTool = (value: ToolbarValue) => {
    if (isMediaKind(value)) {
      if (!input.current) return;
      input.current.accept = mediaAccept[value];
      input.current.click();
      return;
    }
    board.tools.activate(value);
  };

  return (
    <>
      <Toolbar
        className={`absolute bottom-4 left-1/2 w-max max-w-[calc(100%-2rem)] -translate-x-1/2 ${previewing ? "pointer-events-none z-20 opacity-60" : "z-10"}`}
        tools={toolbarFor(readOnly, previewing)}
        value={tool}
        onValueChange={selectTool}
        trailing={
          readOnly && (
            <span className="text-muted-foreground inline-flex h-[36px] shrink-0 items-center gap-[8px] px-[8px] [font:var(--type-label)]">
              <Lock aria-hidden="true" size={16} strokeWidth={1.5} />
              Просмотр
            </span>
          )
        }
      />
      <input
        ref={input}
        type="file"
        multiple
        hidden
        data-testid="board-media-input"
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          if (files.length > 0) void board.elements.addFiles(files);
        }}
      />
    </>
  );
};
