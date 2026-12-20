import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
} from "y-protocols/awareness";
import * as Y from "yjs";

import { PresenceProvider } from "../../model/presence";
import { createPresenceStore } from "../../model/presence-store";
import { EditLocks } from "./edit-locks";

type Box = { minX: number; minY: number; maxX: number; maxY: number };
const bounds: Record<string, Box> = {
  redis: { minX: 10, minY: 20, maxX: 110, maxY: 70 },
  kafka: { minX: 200, minY: 50, maxX: 260, maxY: 120 },
};
const editor = vi.hoisted(() => ({
  camera: { worldToScreen: (point: { x: number; y: number }) => point },
  scene: { getBounds: (id: string): Box | undefined => bounds[id] },
}));

vi.mock("apeiro/react", () => ({
  useBoardState: (select: (value: typeof editor) => unknown) => select(editor),
}));

const katya = { id: "3", name: "Катя", color: "#9333ea", role: "editor" };
const ivan = { id: "4", name: "Иван", color: "#ea580c", role: "editor" };

function peerSelects(
  local: Awareness,
  peer: Awareness,
  selection: string[],
  user = katya,
) {
  peer.setLocalState({
    "apeiro:apeiro": { user, cursor: null, selection },
  });
  act(() => {
    applyAwarenessUpdate(
      local,
      encodeAwarenessUpdate(peer, [peer.clientID]),
      "test",
    );
  });
}

function renderLocks() {
  const local = new Awareness(new Y.Doc());
  render(
    <PresenceProvider store={createPresenceStore(local)}>
      <EditLocks />
    </PresenceProvider>,
  );
  return local;
}

// Рамка вокруг выделения: ближайший к подписи слой без доступности.
function frameOf(label: HTMLElement) {
  return label.closest<HTMLElement>('[aria-hidden="true"]');
}

describe("EditLocks", () => {
  it("подписывает блок, который выделил другой участник, и снимает метку после", () => {
    const local = renderLocks();
    const peer = new Awareness(new Y.Doc());
    peerSelects(local, peer, ["redis"]);
    expect(screen.getByText("Катя редактирует")).toBeInTheDocument();

    peerSelects(local, peer, []);
    expect(screen.queryByText("Катя редактирует")).not.toBeInTheDocument();
    peer.destroy();
    local.destroy();
  });

  it("рамка не перехватывает указатель у холста", () => {
    const local = renderLocks();
    const peer = new Awareness(new Y.Doc());

    peerSelects(local, peer, ["redis"]);

    // .ap-ui > * движка в слое apeiro, который объявлен раньше Tailwind: утилите
    // !important не нужен (порядок слоёв проверяет тест globals.css).
    expect(frameOf(screen.getByText("Катя редактирует"))).toHaveClass(
      "pointer-events-none",
    );
    peer.destroy();
    local.destroy();
  });

  it("красит рамку и подпись в цвет участника", () => {
    const local = renderLocks();
    const peer = new Awareness(new Y.Doc());

    peerSelects(local, peer, ["redis"]);

    const label = screen.getByText("Катя редактирует");
    expect(label.parentElement).toHaveStyle({
      backgroundColor: katya.color,
      color: "rgb(255, 255, 255)",
    });
    expect(frameOf(label)).toHaveStyle({ borderColor: katya.color });
    peer.destroy();
    local.destroy();
  });

  it("обводит несколько выделенных элементов одной рамкой с одной подписью", () => {
    const local = renderLocks();
    const peer = new Awareness(new Y.Doc());

    peerSelects(local, peer, ["redis", "kafka"]);

    const labels = screen.getAllByText("Катя редактирует");
    expect(labels).toHaveLength(1);
    expect(frameOf(labels[0]!)).toHaveStyle({
      left: "6px",
      top: "16px",
      width: "258px",
      height: "108px",
    });
    peer.destroy();
    local.destroy();
  });

  it("у разных участников свои рамки", () => {
    const local = renderLocks();
    const first = new Awareness(new Y.Doc());
    const second = new Awareness(new Y.Doc());

    peerSelects(local, first, ["redis"]);
    peerSelects(local, second, ["kafka"], ivan);

    expect(frameOf(screen.getByText("Катя редактирует"))).toHaveStyle({
      borderColor: katya.color,
    });
    expect(frameOf(screen.getByText("Иван редактирует"))).toHaveStyle({
      borderColor: ivan.color,
    });
    first.destroy();
    second.destroy();
    local.destroy();
  });
});
