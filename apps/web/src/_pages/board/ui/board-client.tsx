"use client";

import dynamic from "next/dynamic";
import { useState } from "react";

import { BoardLoading, type BoardProgress } from "./board-loading";

// Доска работает только в браузере: холст, Y.Doc и сокет на сервере не создаём.
const Board = dynamic(() => import("./board").then((module) => module.Board), {
  ssr: false,
});

export function BoardClient({ boardId }: { boardId: string }) {
  const [progress, setProgress] = useState<BoardProgress>({
    percent: 0,
    failed: false,
  });

  return (
    <div className="relative h-full w-full">
      <Board boardId={boardId} onProgress={setProgress} />
      {!progress.failed && <BoardLoading percent={progress.percent} />}
    </div>
  );
}
