import { expect, it } from "vitest";

import { formatDeletedAt } from "./format-deleted-at";

const now = new Date(2026, 11, 11, 12, 0);

it.each([
  [new Date(2026, 11, 11, 10, 24), "Сегодня в 10:24"],
  [new Date(2026, 11, 11, 12, 5), "Сегодня в 12:05"],
  [new Date(2026, 11, 10, 18, 2), "Вчера в 18:02"],
  [new Date(2026, 10, 7, 9, 0), "7 ноября"],
  [new Date(2025, 9, 25, 9, 0), "25 октября 2025 г."],
])("форматирует %s", (date, text) => {
  expect(formatDeletedAt(date, now)).toBe(text);
});

it("считает вчерашним последний день прошлого месяца", () => {
  expect(
    formatDeletedAt(new Date(2026, 10, 30, 23, 59), new Date(2026, 11, 1, 8)),
  ).toBe("Вчера в 23:59");
});
