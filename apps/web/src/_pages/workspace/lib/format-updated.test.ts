import { expect, it } from "vitest";

import { formatUpdated } from "./format-updated";

const now = new Date(2026, 11, 11, 15, 30);

it("пишет недавние правки относительным временем", () => {
  expect(formatUpdated(new Date(2026, 11, 11, 15, 29, 40), now)).toBe(
    "только что",
  );
  expect(formatUpdated(new Date(2026, 11, 11, 15, 18), now)).toBe(
    "12 минут назад",
  );
  expect(formatUpdated(new Date(2026, 11, 11, 13, 10), now)).toBe(
    "2 часа назад",
  );
});

it("пишет вчера и дату для старых правок", () => {
  expect(formatUpdated(new Date(2026, 11, 10, 23, 50), now)).toBe("вчера");
  expect(formatUpdated(new Date(2026, 10, 5, 9, 0), now)).toBe("5 ноября");
  expect(formatUpdated(new Date(2025, 9, 28, 9, 0), now)).toBe(
    "28 октября 2025 г.",
  );
});
