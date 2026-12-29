import { render } from "@testing-library/react";
import type { BoardProps } from "apeiro/react";
import { expect, it, vi } from "vitest";

import { ToastProvider } from "@/shared/ui/toast";

import { BoardSessionProvider } from "../model/board-session";
import { BoardUiProvider } from "../model/board-ui";
import { closeLiveDocument, openLiveDocument } from "../model/live-document";
import { BoardCanvas } from "./board-canvas";

const capture = vi.hoisted(() => vi.fn<(key?: readonly unknown[]) => void>());
vi.mock("apeiro/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("apeiro/react")>();
  return {
    ...actual,
    Board(props: BoardProps) {
      capture(actual.Board(props).props.collaboration?.key);
      return null;
    },
  };
});
vi.mock("@/shared/lib/theme", () => ({ useTheme: () => ({ theme: "light" }) }));

it("сохраняет ключ подключения при обновлении имени и меняет его для нового документа", () => {
  const first = openLiveDocument();
  const second = openLiveDocument();
  const view = (live: typeof first, name: string) => (
    <ToastProvider>
      <BoardUiProvider>
        <BoardSessionProvider
          value={{
            boardId: "0b8f2f6c-3f8e-4c41-9a5e-6a3f1c2d4e5f",
            role: "editor",
            readOnly: false,
            user: { id: 1, name },
          }}
        >
          <BoardCanvas
            live={live}
            title="План"
            onRetry={() => undefined}
            onCanvasChange={() => undefined}
          />
        </BoardSessionProvider>
      </BoardUiProvider>
    </ToastProvider>
  );
  try {
    const { rerender } = render(view(first, "Участник"));
    const key = capture.mock.lastCall?.[0];
    // В dev ссылка на фабрику стабильна, но минификатор может встроить её в рендер.
    // Строковый идентификатор адаптера сохраняет значение и после минификации.
    expect(key?.[0]).toBeTypeOf("string");
    rerender(view(first, "Анна"));
    const next = capture.mock.lastCall?.[0];
    expect(next).toHaveLength(key?.length ?? 0);
    expect(key?.every((item, index) => Object.is(item, next?.[index]))).toBe(
      true,
    );
    rerender(view(second, "Анна"));
    expect(capture.mock.lastCall?.[0]).toContain(second.document);
  } finally {
    closeLiveDocument(first);
    closeLiveDocument(second);
  }
});
