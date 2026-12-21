import { act, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { TooltipProvider } from "@/shared/ui/tooltip";

import {
  BoardUiProvider,
  useBoardUiStore,
  type BoardUiState,
} from "../../model/board-ui";
import { BoardUndoRedo } from "./board-undo-redo";

vi.mock("apeiro/react", () => ({
  useBoard: () => ({
    history: { undo: vi.fn<() => void>(), redo: vi.fn<() => void>() },
  }),
  useHistory: () => ({ canUndo: true, canRedo: true }),
}));

it("не даёт отменять правки живой доски, пока открыт просмотр версии", () => {
  let store: { getState: () => BoardUiState } | undefined;
  const Grab = () => {
    store = useBoardUiStore();
    return null;
  };
  render(
    <BoardUiProvider>
      <TooltipProvider>
        <Grab />
        <BoardUndoRedo />
      </TooltipProvider>
    </BoardUiProvider>,
  );
  expect(screen.getByRole("button", { name: "Отменить" })).toBeEnabled();

  act(() => store?.getState().previewVersion("v1"));

  expect(screen.getByRole("button", { name: "Отменить" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Повторить" })).toBeDisabled();
});
