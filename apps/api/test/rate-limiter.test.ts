import { afterEach, expect, it, vi } from "vitest";

import { RateLimiter } from "../src/common/rate-limiter.js";

afterEach(() => {
  vi.useRealTimers();
});

it("пропускает всплеск, режет поток и восстанавливается со временем", () => {
  vi.useFakeTimers();
  const limiter = new RateLimiter(10, 3);

  expect([1, 2, 3, 4].map(() => limiter.take())).toEqual([
    true,
    true,
    true,
    false,
  ]);

  vi.advanceTimersByTime(100);
  expect(limiter.take()).toBe(true);
  expect(limiter.take()).toBe(false);
});

it("не замирает, когда системные часы переводят назад", () => {
  vi.useFakeTimers({ now: new Date("2026-12-15T12:00:00.000Z") });
  const limiter = new RateLimiter(10, 1);
  expect(limiter.take()).toBe(true);

  vi.setSystemTime(new Date("2026-12-15T11:00:00.000Z"));
  vi.advanceTimersByTime(100);

  expect(limiter.take()).toBe(true);
});
