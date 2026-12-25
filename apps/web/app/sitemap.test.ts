import { afterEach, describe, expect, it, vi } from "vitest";

import sitemap from "./sitemap";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("sitemap", () => {
  it("добавляет главную страницу в sitemap в production", () => {
    vi.stubEnv("APP_ENV", "production");

    expect(sitemap()).toEqual([
      {
        url: "https://pg-8.ru",
        changeFrequency: "weekly",
        priority: 1,
      },
    ]);
  });

  it("возвращает пустой sitemap вне production", () => {
    vi.stubEnv("APP_ENV", "development");

    expect(sitemap()).toEqual([]);
  });
});
