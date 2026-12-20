import { describe, expect, it } from "vitest";

import { canManageThread, lastActivityAt, pinPeople } from "./comment-thread";

const andrey = { id: 1, name: "Андрей" };
const nikita = { id: 2, name: "Никита" };
const katya = { id: 3, name: "Катя" };
const olya = { id: 4, name: "Оля" };

function thread(...authors: (typeof andrey)[]) {
  return {
    id: "5d6e7f80-9a1b-4c2d-8e3f-4a5b6c7d8e9f",
    boardId: "0b8f2f6c-3f8e-4c41-9a5e-6a3f1c2d4e5f",
    anchor: { elementId: null, dx: 0, dy: 0, x: 0, y: 0 },
    createdBy: andrey,
    resolved: false,
    createdAt: "2026-12-08T10:00:00.000Z",
    messages: authors.map((author, index) => ({
      id: `6e7f8091-ab2c-4d3e-9f40-5b6c7d8e9fa${index}`,
      author,
      text: "…",
      createdAt: `2026-12-08T1${index}:00:00.000Z`,
    })),
  };
}

describe("canManageThread", () => {
  it("редактору даёт любые ветки, наблюдателю только свои", () => {
    const viewer = (id: number | null) => ({
      readOnly: true,
      user: { id, name: "Гость" },
    });
    const own = thread(andrey);

    expect(
      canManageThread(own, { readOnly: false, user: { id: 2, name: "Н" } }),
    ).toBe(true);
    expect(canManageThread(own, viewer(1))).toBe(true);
    expect(canManageThread(own, viewer(2))).toBe(false);
    expect(canManageThread(own, viewer(null))).toBe(false);
  });
});

describe("pinPeople", () => {
  it("без ответов показывает только автора", () => {
    expect(pinPeople(thread(andrey, andrey))).toEqual([andrey]);
  });

  it("добавляет ответивших по разу, автор первым", () => {
    expect(pinPeople(thread(andrey, nikita, andrey, nikita))).toEqual([
      andrey,
      nikita,
    ]);
  });

  it("из многих ответивших берёт двух последних", () => {
    expect(pinPeople(thread(andrey, nikita, katya, olya, katya))).toEqual([
      andrey,
      olya,
      katya,
    ]);
  });
});

describe("lastActivityAt", () => {
  it("берёт время последнего сообщения, а без сообщений — создания ветки", () => {
    expect(lastActivityAt(thread(andrey, nikita))).toBe(
      "2026-12-08T11:00:00.000Z",
    );
    expect(lastActivityAt(thread())).toBe("2026-12-08T10:00:00.000Z");
  });
});
