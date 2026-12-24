"use client";

import type { BoardEditor } from "apeiro";
import { useBoard, useBoardState, useZoomPercent } from "apeiro/react";

import { Zoom } from "@/shared/ui/zoom";

import { boardConfig } from "../../config/board";

const { minZoom, maxZoom } = boardConfig.camera;
const selectCanZoomIn = (editor: BoardEditor) => editor.camera.zoom < maxZoom;
const selectCanZoomOut = (editor: BoardEditor) => editor.camera.zoom > minZoom;

export const BoardZoom = () => {
  const board = useBoard();
  const zoomPercent = useZoomPercent();
  const canZoomIn = useBoardState(selectCanZoomIn);
  const canZoomOut = useBoardState(selectCanZoomOut);

  return (
    <Zoom
      className="absolute right-4 bottom-4 z-10"
      zoomPercent={zoomPercent}
      canZoomIn={canZoomIn}
      canZoomOut={canZoomOut}
      onZoomIn={() => board.camera.zoomTo("in")}
      onZoomOut={() => board.camera.zoomTo("out")}
      onShowAll={() => board.camera.zoomTo("fit")}
      onShowSelection={() => board.camera.zoomTo("selection")}
      onSetZoom={(percent) => board.camera.zoomTo(percent / 100)}
    />
  );
};
