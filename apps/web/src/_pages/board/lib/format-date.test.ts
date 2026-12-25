import { describe, expect, it } from "vitest";

import {
  formatDay,
  formatDayTime,
  formatTime,
  formatTimestamp,
  isSameDay,
} from "./format-date";

const now = new Date(2026, 10, 9, 12, 0);

describe("formatDayTime", () => {
  it("называет сегодня и вчера словами", () => {
    expect(formatDayTime(new Date(2026, 10, 9, 10, 24), now)).toBe(
      "Сегодня, 10:24",
    );
    expect(formatDayTime(new Date(2026, 10, 8, 18, 40), now)).toBe(
      "Вчера, 18:40",
    );
  });

  it("для прошлых дней пишет число и месяц, год только не текущий", () => {
    expect(formatDayTime(new Date(2026, 10, 7, 9, 5), now)).toBe(
      "7 ноября, 09:05",
    );
    expect(formatDayTime(new Date(2025, 11, 31, 23, 0), now)).toBe(
      "31 декабря 2025, 23:00",
    );
  });
});

describe("formatTimestamp", () => {
  it("сегодня пишет только время, раньше — день и время", () => {
    expect(formatTimestamp(new Date(2026, 10, 9, 10, 12), now)).toBe("10:12");
    expect(formatTimestamp(new Date(2026, 10, 8, 10, 12), now)).toBe(
      "Вчера, 10:12",
    );
  });
});

describe("formatDay", () => {
  it("называет день с заглавной буквы, без времени", () => {
    expect(formatDay(new Date(2026, 10, 9, 10, 0), now)).toBe("Сегодня");
    expect(formatDay(new Date(2026, 10, 8, 23, 59), now)).toBe("Вчера");
    expect(formatDay(new Date(2026, 10, 2, 10, 0), now)).toBe("2 ноября");
  });
});

describe("formatTime и isSameDay", () => {
  it("пишет часы и минуты и сравнивает дни по местному времени", () => {
    expect(formatTime(new Date(2026, 10, 9, 9, 5))).toBe("09:05");
    expect(
      isSameDay(new Date(2026, 10, 9, 0, 0), new Date(2026, 10, 9, 23, 59)),
    ).toBe(true);
    expect(
      isSameDay(new Date(2026, 10, 9, 0, 0), new Date(2026, 10, 8, 23, 59)),
    ).toBe(false);
  });
});
