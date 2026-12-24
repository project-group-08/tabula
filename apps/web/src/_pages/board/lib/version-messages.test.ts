import { describe, expect, it } from "vitest";

import {
  restoreConfirmation,
  versionRestoredMessage,
} from "./version-messages";

const now = new Date(2026, 11, 1, 12, 0);
const createdAt = new Date(2026, 10, 8, 14, 20);
const plain = (text: string) => text.replace(/\s/g, " ");

describe("versionRestoredMessage", () => {
  it("своё восстановление: дата версии и где прежнее состояние", () => {
    const message = versionRestoredMessage(createdAt, null, now);

    expect(plain(message.title)).toBe("Восстановлена версия от 8 ноября");
    expect(plain(message.description)).toBe(
      "Прежнее состояние доски сохранено в истории",
    );
  });

  it("чужое восстановление называет автора и успокаивает насчёт своих правок", () => {
    const message = versionRestoredMessage(createdAt, "Никита", now);

    expect(plain(message.title)).toBe("Восстановлена версия от 8 ноября");
    expect(plain(message.description)).toBe(
      "Автор: Никита. Ваши последние правки сохранены в истории",
    );
  });

  it("день версии пишет со строчной буквы", () => {
    const today = new Date(2026, 11, 1, 9, 0);

    expect(versionRestoredMessage(today, null, now).title).toBe(
      "Восстановлена версия от сегодня",
    );
  });
});

describe("restoreConfirmation", () => {
  it("спрашивает про версию и говорит, сколько людей заденет восстановление", () => {
    const message = restoreConfirmation(createdAt, 2, now);

    expect(plain(message.title)).toBe("Восстановить версию от 8 ноября?");
    expect(message.description).toContain(
      "Сейчас на доске работают ещё 2 человека",
    );
  });

  it("без других участников не пугает ими", () => {
    expect(restoreConfirmation(createdAt, 0, now).description).not.toContain(
      "Сейчас на доске",
    );
  });
});
