import { Board as ApeiroBoard } from "apeiro/react";
import { useState } from "react";

import "apeiro/styles.css";

import { useTheme } from "@/shared/lib/theme";
import { TooltipProvider } from "@/shared/ui/tooltip";

import { boardConfig } from "../config/board";
import { BoardUiProvider, useBoardUi } from "../model/board-ui";
import { CommentsProvider } from "../model/comments";
import { PresenceProvider } from "../model/presence";
import { Toolbar } from "./bottom-bar/toolbar";
import { UndoRedo } from "./bottom-bar/undo-redo";
import { Zoom } from "./bottom-bar/zoom";
import { CommentsLayer } from "./comments/comments-layer";
import { ConnectionToasts } from "./connection/connection";
import { ExportArea } from "./export/export-area";
import { ExportDialog } from "./export/export-dialog";
import { HistoryPanel } from "./history/history-panel";
import { VersionBanner } from "./history/version-banner";
import { SelectionPanel } from "./selection-panel/selection-panel";
import { TextPanel } from "./text-panel/text-panel";
import { BoardTopBar } from "./top-bar/board-top-bar";

export function Board() {
  return (
    <BoardUiProvider>
      <PresenceProvider>
        <CommentsProvider>
          <BoardView />
        </CommentsProvider>
      </PresenceProvider>
    </BoardUiProvider>
  );
}

function BoardView() {
  const { theme } = useTheme();
  const startComment = useBoardUi((state) => state.startComment);
  const [title, setTitle] = useState("Без названия");

  return (
    <ApeiroBoard
      className="h-full w-full"
      config={{
        ...boardConfig,
        theme,
        onComment: startComment,
      }}
    >
      <TooltipProvider>
        <ConnectionToasts />
        <CommentsLayer />
        <SelectionPanel />
        <TextPanel />
        <BoardTopBar title={title} onRename={setTitle} />
        <HistoryPanel />
        <VersionBanner />
        <UndoRedo />
        <div className="absolute bottom-[var(--space-16)] left-1/2 flex w-max max-w-[calc(100%-2*var(--space-16))] -translate-x-1/2 items-center gap-[var(--space-8)]">
          <Toolbar />
        </div>
        <Zoom />
        <ExportDialog title={title} />
        <ExportArea title={title} />
      </TooltipProvider>
    </ApeiroBoard>
  );
}
