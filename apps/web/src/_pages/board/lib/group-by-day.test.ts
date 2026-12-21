import { describe, expect, it } from "vitest";

import { groupByDay } from "./group-by-day";

const now = new Date(2026, 10, 9, 12, 0);
const at = (day: number, hour: number) => ({
  id: `${day}-${hour}`,
  createdAt: new Date(2026, 10, day, hour, 0),
});

describe("groupByDay", () => {
  it("собирает записи одного дня под одним заголовком, не меняя порядок", () => {
    const groups = groupByDay(
      [at(9, 11), at(9, 9), at(8, 18), at(2, 10), at(2, 8)],
      (item) => item.createdAt,
      now,
    );

    expect(
      groups.map(({ heading, items }) => [heading, items.map(({ id }) => id)]),
    ).toEqual([
      ["Сегодня", ["9-11", "9-9"]],
      ["Вчера", ["8-18"]],
      ["2 ноября", ["2-10", "2-8"]],
    ]);
  });

  it("для пустого списка не даёт групп", () => {
    expect(groupByDay([], () => now, now)).toEqual([]);
  });
});
