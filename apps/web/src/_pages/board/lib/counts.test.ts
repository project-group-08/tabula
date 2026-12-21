import { describe, expect, it } from "vitest";

import { peopleCount, replyCount, versionCount } from "./counts";

describe("счётчики доски", () => {
  it("склоняют «ответ»", () => {
    expect(replyCount(1)).toBe("1 ответ");
    expect(replyCount(3)).toBe("3 ответа");
    expect(replyCount(5)).toBe("5 ответов");
    expect(replyCount(21)).toBe("21 ответ");
  });

  it("склоняют «версия»", () => {
    expect(versionCount(1)).toBe("1 версия");
    expect(versionCount(2)).toBe("2 версии");
    expect(versionCount(12)).toBe("12 версий");
    expect(versionCount(22)).toBe("22 версии");
  });

  it("склоняют «человек»", () => {
    expect(peopleCount(1)).toBe("1 человек");
    expect(peopleCount(2)).toBe("2 человека");
    expect(peopleCount(5)).toBe("5 человек");
    expect(peopleCount(21)).toBe("21 человек");
    expect(peopleCount(22)).toBe("22 человека");
  });
});
