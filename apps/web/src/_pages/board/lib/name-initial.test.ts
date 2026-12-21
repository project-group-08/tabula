import { describe, expect, it } from "vitest";

import { nameInitial } from "./name-initial";

describe("nameInitial", () => {
  it("берёт первую букву имени заглавной", () => {
    expect(nameInitial("  андрей")).toBe("А");
  });

  it("не режет эмодзи пополам", () => {
    expect(nameInitial("😀 Смайл")).toBe("😀");
  });

  it("для пустого имени даёт вопрос", () => {
    expect(nameInitial(" ")).toBe("?");
  });
});
