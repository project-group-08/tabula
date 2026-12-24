import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BoardElement, SceneChanges } from "apeiro";
import { describe, expect, it, vi } from "vitest";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";

import { ToastProvider } from "@/shared/ui/toast";

import { PresenceProvider } from "../../model/presence";
import { createPresenceStore } from "../../model/presence-store";
import { DeletionNotice } from "./deletion-notice";

type Changes = Pick<SceneChanges, "origin" | "removed" | "previous">;

const redis = {
  id: "redis",
  type: "rect",
  x: 0,
  y: 0,
  width: 100,
  height: 50,
  rotation: 0,
  z: 1,
  text: {
    runs: [{ text: "Redis" }],
    fontSize: 16,
    align: "center",
    verticalAlign: "middle",
    color: 0x000000ff,
  },
} as BoardElement;

const board = vi.hoisted(() => {
  const listeners = {
    scene: new Set<(changes: unknown) => void>(),
    selection: new Set<() => void>(),
  };
  const elements = new Map<string, unknown>();
  return {
    listeners,
    elements,
    selection: { ids: [] as string[] },
    text: { editing: null as string | null },
    on: (event: string, listener: () => void) => {
      if (event !== "selection") return () => undefined;
      listeners.selection.add(listener);
      return () => listeners.selection.delete(listener);
    },
    scene: {
      has: (id: string) => elements.has(id),
      add: vi.fn<(element: { id: string }) => void>((element) => {
        elements.set(element.id, element);
      }),
      transact: (action: () => void) => action(),
      subscribe: (listener: (changes: unknown) => void) => {
        listeners.scene.add(listener);
        return () => listeners.scene.delete(listener);
      },
    },
  };
});

vi.mock("apeiro/react", () => ({ useBoard: () => board }));

function setup() {
  board.elements.clear();
  board.elements.set(redis.id, redis);
  board.selection.ids = [redis.id];
  const store = createPresenceStore(new Awareness(new Y.Doc()));
  render(
    <ToastProvider>
      <PresenceProvider store={store}>
        <DeletionNotice />
      </PresenceProvider>
    </ToastProvider>,
  );
  return userEvent.setup();
}

// Как движок: сначала убирает удалённое из выделения, потом сообщает об изменении.
function deleteRemotely(origin: string | undefined) {
  act(() => {
    board.elements.delete(redis.id);
    board.selection.ids = [];
    for (const listener of board.listeners.selection) listener();
    const changes: Changes = {
      origin,
      removed: [redis.id],
      previous: new Map([[redis.id, redis]]),
    };
    for (const listener of board.listeners.scene) listener(changes);
  });
}

describe("DeletionNotice", () => {
  it("сообщает о чужом удалении того, что правил пользователь, и возвращает блок", async () => {
    const user = setup();

    deleteRemotely("remote");

    expect(
      await screen.findByText("Участник удалил блок «Redis»"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Вы редактировали его в этот момент"),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Вернуть" }));
    expect(board.scene.add).toHaveBeenCalledWith(redis);
    expect(board.scene.has(redis.id)).toBe(true);
  });

  it("не сообщает о своих удалениях", () => {
    setup();

    deleteRemotely(undefined);

    expect(screen.queryByText(/удалил/)).not.toBeInTheDocument();
  });
});
