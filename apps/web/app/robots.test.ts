import { afterEach, describe, expect, it, vi } from "vitest";

import robots from "./robots";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("robots", () => {
  it("разрешает индексацию и указывает sitemap в production", () => {
    vi.stubEnv("APP_ENV", "production");

    expect(robots()).toEqual({
      rules: {
        userAgent: "*",
        allow: "/",
      },
      sitemap: "https://pg-8.ru/sitemap.xml",
    });
  });

  it("запрещает индексацию вне production", () => {
    vi.stubEnv("APP_ENV", "development");

    expect(robots()).toEqual({
      rules: {
        userAgent: "*",
        disallow: "/",
      },
    });
  });
});
