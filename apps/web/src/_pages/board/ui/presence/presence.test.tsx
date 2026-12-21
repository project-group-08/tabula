import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BoardEditor, type Box } from "apeiro";
import { BoardProvider } from "apeiro/react";
import { bindYjs } from "apeiro/yjs";
import { Profiler } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from "y-protocols/awareness";
import * as Y from "yjs";

import { PresenceProvider } from "../../model/presence";
import { createPresenceStore } from "../../model/presence-store";
import { FollowPeer } from "./follow-peer";
import { PresenceAvatars } from "./presence-avatars";

// Настоящий движок без холста: участников он узнаёт из Awareness через биндинг Yjs, как
// на доске. Камера без размера холста не двигается: как она идёт за участником, проверяет
// сам движок, а здесь — что интерфейс включает, показывает и выключает слежение.
const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

function send(local: Awareness, peer: Awareness) {
  applyAwarenessUpdate(
    local,
    encodeAwarenessUpdate(peer, [peer.clientID]),
    "test",
  );
}

type Point = { x: number; y: number };

// Участник в формате движка 0.3: курсор, видимая часть и выделение в поле apeiro:apeiro,
// пользователя подписал сервер.
function remote(
  local: Awareness,
  user: { id: string; name: string; role: string; color?: string },
  view: Box | null = null,
) {
  const peer = new Awareness(new Y.Doc());
  cleanups.push(() => peer.destroy());
  let current: { cursor: Point | null; view: Box | null } = {
    cursor: null,
    view,
  };
  const publish = () => {
    peer.setLocalState({
      "apeiro:apeiro": {
        user: { color: "#2563eb", ...user },
        cursor: current.cursor,
        view: current.view,
        selection: [],
        claims: [],
      },
    });
    send(local, peer);
  };
  publish();
  return {
    clientId: peer.clientID,
    moveTo: (cursor: Point) => {
      current = { ...current, cursor };
      act(publish);
    },
    look: (next: Box) => {
      current = { ...current, view: next };
      act(publish);
    },
    leave: () =>
      act(() => removeAwarenessStates(local, [peer.clientID], "test")),
  };
}

function setup() {
  const document = new Y.Doc();
  const local = new Awareness(document);
  // Стор присутствия создаётся раньше биндинга, как в live-document.
  const store = createPresenceStore(local);
  store.setSelf({ userId: 1, name: "Никита", role: "owner" });
  const board = new BoardEditor();
  const binding = bindYjs(board, {
    document,
    awareness: local,
    user: { name: "Никита", color: "#2563eb" },
  });
  cleanups.push(() => {
    binding.destroy();
    board.destroy();
    store.destroy();
    local.destroy();
  });
  const andrey = remote(local, { id: "2", name: "Андрей", role: "editor" });
  const katya = remote(
    local,
    { id: "3", name: "Екатерина", role: "editor", color: "#16a34a" },
    { minX: 170, minY: 160, maxX: 670, maxY: 560 },
  );
  let renders = 0;
  render(
    <BoardProvider editor={board}>
      <PresenceProvider store={store}>
        <Profiler id="presence" onRender={() => renders++}>
          <PresenceAvatars />
          <FollowPeer />
        </Profiler>
      </PresenceProvider>
    </BoardProvider>,
  );
  return {
    user: userEvent.setup(),
    board,
    local,
    store,
    andrey,
    katya,
    renders: () => renders,
  };
}

describe("PresenceAvatars", () => {
  it("как в Figma: цветные аватары остальных, за ними свой, справа стрелка", () => {
    setup();

    const list = screen.getByRole("list", { name: "На доске сейчас 3" });
    expect(list).toHaveTextContent("АЕН");
    expect(
      within(list).getByRole("button", { name: "Екатерина" }).firstChild,
    ).toHaveStyle({ backgroundColor: "#16a34a" });
    expect(
      within(list).getByRole("figure", { name: "Никита (вы)" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Все участники" }),
    ).toBeInTheDocument();
  });

  it("движение чужого курсора и вида не перерисовывает React", () => {
    const { store, katya, renders } = setup();
    const before = store.getSnapshot();
    const rendered = renders();

    katya.moveTo({ x: 1, y: 2 });
    katya.look({ minX: 1, minY: 2, maxX: 301, maxY: 202 });

    expect(store.getSnapshot()).toBe(before);
    expect(renders()).toBe(rendered);
  });

  it("показывает одного человека из нескольких вкладок один раз", () => {
    const { local } = setup();

    remote(local, { id: "2", name: "Андрей", role: "editor" });

    expect(
      screen.getByRole("list", { name: "На доске сейчас 3" }),
    ).toBeInTheDocument();
  });

  it("по наведению на участника подсказывает, что можно следовать", async () => {
    const { user } = setup();

    await user.hover(screen.getByRole("button", { name: "Андрей" }));

    expect(
      await screen.findByText("Нажмите, чтобы следовать"),
    ).toBeInTheDocument();
  });

  it("по стрелке открывает список с ролями и пометкой «Вы»", async () => {
    const { user } = setup();

    await user.click(screen.getByRole("button", { name: "Все участники" }));

    const popup = within(await screen.findByRole("dialog"));
    const me = popup.getByRole("button", { name: /Никита/ });
    expect(me).toHaveTextContent("Вы");
    expect(me).toHaveTextContent("Владелец");
    expect(me).toBeDisabled();
    expect(popup.getByRole("button", { name: /Андрей/ })).toHaveTextContent(
      "Редактор",
    );
    expect(popup.getByText("На доске сейчас 3")).toHaveClass("sr-only");
  });

  it("по аватару движок следит за участником, а свой курсор спрятан", async () => {
    const { user, board, katya } = setup();

    await user.click(screen.getByRole("button", { name: "Екатерина" }));

    expect(board.presence.following).toBe(katya.clientId);
    expect(board.presence.cursorHidden).toBe(true);
    expect(screen.getByRole("status")).toHaveTextContent("Слежение: Екатерина");
    // Плашка на одной линии с панелями шапки: тот же отступ сверху и высота ряда.
    expect(screen.getByRole("status").parentElement).toHaveClass(
      "top-[var(--space-16)]",
      "h-[44px]",
      "items-center",
    );
    // Сама плашка компактная: по высоте не растягивается.
    expect(screen.getByRole("status")).not.toHaveClass("h-[44px]");
    expect(screen.getByRole("button", { name: "Екатерина" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await user.click(
      screen.getByRole("button", { name: "Перестать следовать" }),
    );
    expect(board.presence.following).toBeNull();
    expect(board.presence.cursorHidden).toBe(false);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("повторное нажатие на аватар выключает слежение", async () => {
    const { user, board } = setup();
    const avatar = screen.getByRole("button", { name: "Андрей" });

    await user.click(avatar);
    expect(screen.getByRole("status")).toHaveTextContent("Слежение: Андрей");
    await user.click(avatar);

    expect(board.presence.following).toBeNull();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("у участника с двумя вкладками держится одной, а закрытую меняет на другую", async () => {
    const { user, board, local, katya } = setup();
    await user.click(screen.getByRole("button", { name: "Екатерина" }));

    // Вторая вкладка Екатерины смотрит в другое место: слежение за ней не прыгает.
    const katyaTab = remote(
      local,
      { id: "3", name: "Екатерина", role: "editor", color: "#16a34a" },
      { minX: 5000, minY: 5000, maxX: 5500, maxY: 5400 },
    );
    katyaTab.look({ minX: 6000, minY: 6000, maxX: 6500, maxY: 6400 });
    expect(board.presence.following).toBe(katya.clientId);

    // Первую вкладку закрыли: следим за оставшейся.
    katya.leave();
    expect(board.presence.following).toBe(katyaTab.clientId);
    expect(screen.getByRole("status")).toHaveTextContent("Слежение: Екатерина");
  });

  it("плашка пропадает, когда движок кончил слежение: камеру двинули", async () => {
    const { user, board } = setup();
    await user.click(screen.getByRole("button", { name: "Екатерина" }));

    act(() => board.camera.set({ x: 30 }));

    expect(board.presence.following).toBeNull();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(board.presence.cursorHidden).toBe(false);
  });

  it("клик или прокрутка по холсту выходят из наблюдения", async () => {
    const { user, board } = setup();
    await user.click(screen.getByRole("button", { name: "Екатерина" }));
    const layer = () => document.querySelector("[data-observer-layer]");
    expect(layer()).toHaveClass("absolute", "inset-0", "-z-10");

    fireEvent.pointerDown(layer() as Element);
    expect(board.presence.following).toBeNull();
    expect(layer()).toBeNull();

    await user.click(screen.getByRole("button", { name: "Екатерина" }));
    const wheel = new WheelEvent("wheel", { cancelable: true, deltaY: 40 });
    act(() => {
      layer()?.dispatchEvent(wheel);
    });
    expect(wheel.defaultPrevented).toBe(true);
    expect(board.presence.following).toBeNull();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("перестаёт наблюдать по Escape и когда участник ушёл", async () => {
    const { user, board, katya } = setup();
    await user.click(screen.getByRole("button", { name: "Екатерина" }));
    await user.keyboard("{Escape}");
    expect(board.presence.following).toBeNull();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Екатерина" }));
    katya.leave();
    expect(board.presence.following).toBeNull();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("из списка участников тоже включает наблюдение", async () => {
    const { user, board, katya } = setup();
    await user.click(screen.getByRole("button", { name: "Все участники" }));

    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: /Екатерина/,
      }),
    );

    expect(board.presence.following).toBe(katya.clientId);
    expect(screen.getByRole("status")).toHaveTextContent("Слежение: Екатерина");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
