import type { BoardElement } from "apeiro";
import { describe, expect, it } from "vitest";

import { deletionTitle, elementTitle, remoteDeletion } from "./conflict";

function shape(id: string, text?: string): BoardElement {
  return {
    id,
    type: "rect",
    x: 0,
    y: 0,
    width: 100,
    height: 50,
    rotation: 0,
    z: 1,
    ...(text === undefined
      ? {}
      : {
          text: {
            runs: [{ text }],
            fontSize: 16,
            align: "center",
            verticalAlign: "middle",
            color: 0x000000ff,
          },
        }),
  } as BoardElement;
}

describe("elementTitle", () => {
  it("берёт текст блока и сокращает длинный", () => {
    expect(elementTitle(shape("a", "  Redis \n pub/sub "))).toBe(
      "Redis pub/sub",
    );
    expect(elementTitle(shape("a", "х".repeat(60)))).toHaveLength(40);
    expect(elementTitle(shape("a"))).toBeNull();
  });
});

describe("remoteDeletion", () => {
  const redis = shape("redis", "Redis");
  const arrow = shape("arrow");
  const changes = {
    origin: "remote",
    removed: ["redis", "arrow"],
    previous: new Map([
      ["redis", redis],
      ["arrow", arrow],
    ]),
  };

  it("находит чужое удаление того, что правит пользователь, вместе со связями", () => {
    expect(remoteDeletion(changes, new Set(["redis"]))).toEqual({
      elements: [redis, arrow],
      target: redis,
    });
  });

  it("молчит о своих удалениях, отмене и чужих блоках", () => {
    expect(
      remoteDeletion({ ...changes, origin: undefined }, new Set(["redis"])),
    ).toBeNull();
    expect(
      remoteDeletion({ ...changes, origin: "history" }, new Set(["redis"])),
    ).toBeNull();
    expect(remoteDeletion(changes, new Set(["other"]))).toBeNull();
  });
});

describe("deletionTitle", () => {
  it("называет блок, а автора не угадывает", () => {
    expect(deletionTitle(shape("a", "Redis"))).toBe(
      "Участник удалил блок «Redis»",
    );
    expect(deletionTitle(shape("a"))).toBe("Участник удалил блок");
  });
});
