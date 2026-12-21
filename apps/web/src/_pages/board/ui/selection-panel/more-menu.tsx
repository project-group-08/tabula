"use client";

import type { BoardEditor } from "apeiro";
import { useBoard } from "apeiro/react";
import { Copy, Download, Ellipsis, Trash2 } from "lucide-react";

import { IconButton } from "@/shared/ui/icon-button";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@/shared/ui/menu";
import { useToast } from "@/shared/ui/toast";

import { download } from "../../lib/download";

export function MoreMenu() {
  const board = useBoard();
  const toast = useToast();

  const exportSelection = () =>
    exportImage(board).catch(() =>
      toast.add({
        variant: "error",
        title: "Не удалось экспортировать выделенное",
        description: "Попробуйте ещё раз.",
      }),
    );

  return (
    <Menu>
      <MenuTrigger
        render={
          <IconButton aria-label="Ещё действия" className="text-foreground">
            <Ellipsis size={16} strokeWidth={2} />
          </IconButton>
        }
      />
      <MenuContent
        side="top"
        align="center"
        sideOffset={8}
        className="w-[194px]"
      >
        <MenuItem
          className="mb-[2px]"
          icon={<Copy strokeWidth={1.5} />}
          onClick={() => board.clipboard.copy()}
        >
          Копировать
        </MenuItem>
        <MenuItem
          icon={<Download strokeWidth={1.5} />}
          onClick={() => void exportSelection()}
        >
          Экспортировать выделенное
        </MenuItem>
        <MenuSeparator />
        <MenuItem
          destructive
          icon={<Trash2 strokeWidth={1.5} />}
          onClick={() => board.selection.delete()}
        >
          Удалить
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

async function exportImage(board: BoardEditor) {
  const image = await board.exportImage({
    ids: board.selection.ids,
    scale: 2,
  });
  download(image, "selection.png");
}
