import { describe, expect, it } from "vitest";

import { metadata as appMetadata } from "./(app)/layout";
import { metadata as authConfirmMetadata } from "./(auth)/auth/confirm/page";
import { metadata as boardMetadata } from "./b/[boardId]/page";

describe("SEO metadata", () => {
  it.each([
    ["закрытая часть приложения", appMetadata],
    ["подтверждение авторизации", authConfirmMetadata],
    ["страница доски", boardMetadata],
  ])("%s запрещает индексацию", (_name, metadata) => {
    expect(metadata.robots).toEqual({
      index: false,
      follow: false,
    });
  });
});
