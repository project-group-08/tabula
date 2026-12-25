import { presenceColor } from "@tabula/contracts/ws";
import { describe, expect, it } from "vitest";
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
} from "y-protocols/awareness";
import * as Y from "yjs";

import { stampAwarenessUpdate } from "../src/modules/boards/sync/awareness-update.js";

const user = { id: 7, name: "Никита" };

function encode(state: Record<string, unknown> | null) {
  const document = new Y.Doc();
  const awareness = new Awareness(document);
  awareness.setLocalState(state);
  return {
    clientId: document.clientID,
    bytes: encodeAwarenessUpdate(awareness, [document.clientID]),
  };
}

function decode(bytes: Uint8Array, clientId: number) {
  const awareness = new Awareness(new Y.Doc());
  applyAwarenessUpdate(awareness, bytes, "test");
  return awareness.getStates().get(clientId);
}

describe("stampAwarenessUpdate", () => {
  it("подставляет пользователя сессии во все поля Apeiro", () => {
    const { clientId, bytes } = encode({
      "apeiro:board": {
        user: { name: "Чужой", color: "#000" },
        selection: ["a"],
      },
      "apeiro:preview": { cursor: null },
    });

    const stamped = decode(
      stampAwarenessUpdate(bytes, clientId, user, "editor"),
      clientId,
    );

    const expected = {
      id: "7",
      name: "Никита",
      color: presenceColor(7),
      role: "editor",
    };
    expect(stamped).toEqual({
      "apeiro:board": { user: expected, selection: ["a"] },
      "apeiro:preview": { cursor: null, user: expected },
    });
  });

  it("пропускает курсор, видимую часть и захват выделения движка как есть", () => {
    // Формат Apeiro 0.3: по view за участником следуют другие, claims решают, чьё
    // выделение старше. Сервер меняет только пользователя.
    const presence = {
      cursor: { x: 12.5, y: -3 },
      view: { minX: -120, minY: -40, maxX: 1280, maxY: 860 },
      selection: ["a", "b"],
      claims: [3, 4],
    };
    const { clientId, bytes } = encode({
      "apeiro:apeiro": { ...presence, user: { name: "Чужой", color: "#000" } },
    });

    const stamped = decode(
      stampAwarenessUpdate(bytes, clientId, user, "viewer"),
      clientId,
    );

    expect(stamped?.["apeiro:apeiro"]).toEqual({
      ...presence,
      user: {
        id: "7",
        name: "Никита",
        color: presenceColor(7),
        role: "viewer",
      },
    });
  });

  it("пропускает выход из присутствия", () => {
    const document = new Y.Doc();
    const awareness = new Awareness(document);
    awareness.setLocalState({ "apeiro:board": {} });
    awareness.setLocalState(null);
    const bytes = encodeAwarenessUpdate(awareness, [document.clientID]);

    const target = new Awareness(new Y.Doc());
    applyAwarenessUpdate(
      target,
      stampAwarenessUpdate(bytes, document.clientID, user, "editor"),
      "test",
    );

    expect(target.getStates().has(document.clientID)).toBe(false);
  });

  it("отклоняет чужой clientID и мусор", () => {
    const { clientId, bytes } = encode({ "apeiro:board": {} });

    expect(() =>
      stampAwarenessUpdate(bytes, clientId + 1, user, "editor"),
    ).toThrow("Присутствие должно описывать только этого участника");
    expect(() =>
      stampAwarenessUpdate(bytes.subarray(0, -2), clientId, user, "editor"),
    ).toThrow("Повреждённый апдейт присутствия");
  });

  it("отклоняет clock длиннее безопасного целого, а не зависает", () => {
    const { clientId } = encode({ "apeiro:board": {} });
    const id: number[] = [];
    for (let rest = clientId; ; rest = Math.floor(rest / 128)) {
      if (rest < 0x80) {
        id.push(rest);
        break;
      }
      id.push((rest % 128) | 0x80);
    }
    const update = (clock: number[]) =>
      Uint8Array.from([1, ...id, ...clock, 2, 0x7b, 0x7d]);

    expect(() =>
      stampAwarenessUpdate(
        update([...Array.from({ length: 8 }, () => 0x80), 0x01]),
        clientId,
        user,
        "editor",
      ),
    ).toThrow("Повреждённый апдейт присутствия");
    expect(() =>
      stampAwarenessUpdate(
        update([...Array.from({ length: 147 }, () => 0x80), 0x01]),
        clientId,
        user,
        "editor",
      ),
    ).toThrow("Повреждённый апдейт присутствия");
  });
});
