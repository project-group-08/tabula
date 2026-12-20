"use client";

import {
  useBoard,
  useBoardState,
  useFloating,
  useSelectionScreenBounds,
} from "apeiro/react";
import type { ReactNode } from "react";

import { Button } from "@/shared/ui/button";
import { SelectionToolbar } from "@/shared/ui/selection-toolbar";
import { Separator } from "@/shared/ui/separator";

import { floatingToolbarOptions } from "../../config/board";
import { groupingActions } from "../../config/selection";
import {
  selectionBlocks,
  selectSelectionToolbar,
  type Grouping,
} from "../../model/selection";
import { ConnectorControls } from "./connector-controls";
import { ImageControls } from "./image-controls";
import { MoreMenu } from "./more-menu";
import { StyleControls } from "./style-controls";

export function SelectionPanel({ ai }: { ai?: ReactNode }) {
  const state = useBoardState(selectSelectionToolbar);

  if (state === null) return null;

  const { grouping, image, line, style } = selectionBlocks(state);

  return (
    <Floating>
      {grouping !== null && (
        <>
          <GroupingButton grouping={grouping} />
          <Separator orientation="vertical" decorative />
        </>
      )}
      {image !== null && (
        <>
          <ImageControls fit={image} />
          <Separator orientation="vertical" decorative />
        </>
      )}
      {line !== null && (
        <>
          <ConnectorControls {...line} />
          <Separator orientation="vertical" decorative />
        </>
      )}
      {style !== null && (
        <>
          <StyleControls {...style} />
          <Separator orientation="vertical" decorative />
        </>
      )}
      {ai}
      <MoreMenu />
    </Floating>
  );
}

function Floating({ children }: { children: ReactNode }) {
  const bounds = useSelectionScreenBounds();
  const { ref, style } = useFloating(bounds, floatingToolbarOptions);

  return (
    <SelectionToolbar
      aria-label="Действия с выделением"
      ref={ref}
      style={style}
    >
      {children}
    </SelectionToolbar>
  );
}

function GroupingButton({ grouping }: { grouping: Grouping }) {
  const board = useBoard();
  const { label, icon: Icon } = groupingActions[grouping];

  return (
    <Button
      variant="ghost"
      size="small"
      leadingIcon={<Icon size={16} strokeWidth={2} />}
      onClick={() => board.selection[grouping]()}
    >
      {label}
    </Button>
  );
}
