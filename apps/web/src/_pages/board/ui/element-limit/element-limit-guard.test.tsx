import { BOARD_ELEMENTS_MAX } from "@tabula/contracts/common";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/shared/ui/toast";

import { ElementLimitGuard } from "./element-limit-guard";

const board = vi.hoisted(() => ({
  guards: [] as ((id: string, origin: string | undefined) => boolean)[],
  ids: new Set<string>(),
  scene: {
    size: 0,
    has: (id: string) => board.ids.has(id),
    addEditGuard: (
      guard: (id: string, origin: string | undefined) => boolean,
    ) => {
      board.guards.push(guard);
      return () => undefined;
    },
  },
}));

vi.mock("apeiro/react", () => ({ useBoard: () => board }));

function setup(size: number) {
  board.guards.length = 0;
  board.ids = new Set(["existing"]);
  board.scene.size = size;
  render(
    <ToastProvider>
      <ElementLimitGuard />
    </ToastProvider>,
  );
  const [guard] = board.guards;
  if (!guard) throw new Error("Охранник правок не поставлен");
  return guard;
}

describe("ElementLimitGuard", () => {
  it("пропускает новые элементы, пока лимит не достигнут", () => {
    const guard = setup(BOARD_ELEMENTS_MAX - 1);

    expect(guard("new", undefined)).toBe(true);
  });

  it("на лимите не даёт создать новый элемент и объясняет почему", async () => {
    const guard = setup(BOARD_ELEMENTS_MAX);

    expect(guard("new", undefined)).toBe(false);
    expect(guard("existing", undefined)).toBe(true);
    expect(guard("new", "remote")).toBe(true);
    expect(
      await screen.findByText("На доске слишком много элементов"),
    ).toBeInTheDocument();
  });
});
