import { expect, it } from "vitest";
import * as Y from "yjs";

import { restoreDocument } from "../src/restore.js";

function element(document: Y.Doc, id: string, text: string, bold = false) {
  const record = new Y.Map<unknown>();
  const content = new Y.Text();
  content.insert(0, text, bold ? { bold: true } : {});
  record.set("text", content);
  record.set("x", 10);
  document.getMap("apeiro:elements").set(id, record);
}

it("возвращает содержимое версии и не трогает совпадающие элементы", () => {
  const version = new Y.Doc();
  element(version, "same", "Как было");
  element(version, "changed", "Старый текст");
  const live = new Y.Doc();
  Y.applyUpdate(live, Y.encodeStateAsUpdate(version));
  const same = live.getMap("apeiro:elements").get("same");
  live.getMap("apeiro:elements").delete("changed");
  element(live, "changed", "Новый текст");
  element(live, "added", "Лишний");

  restoreDocument(live, Y.encodeStateAsUpdate(version), "restore");

  const elements = live.getMap<Y.Map<unknown>>("apeiro:elements");
  expect(elements.toJSON()).toEqual(version.getMap("apeiro:elements").toJSON());
  expect(elements.get("same")).toBe(same);
});

it("замечает смену оформления текста", () => {
  const version = new Y.Doc();
  element(version, "sticky", "Текст", true);
  const live = new Y.Doc();
  element(live, "sticky", "Текст", false);

  restoreDocument(live, Y.encodeStateAsUpdate(version), "restore");

  const text = live
    .getMap<Y.Map<Y.Text>>("apeiro:elements")
    .get("sticky")
    ?.get("text");
  expect(text?.toDelta()).toEqual([
    { insert: "Текст", attributes: { bold: true } },
  ]);
});

it("делает восстановление одной транзакцией с переданным origin", () => {
  const version = new Y.Doc();
  element(version, "sticky", "Было");
  const live = new Y.Doc();
  element(live, "sticky", "Стало");
  const origins: unknown[] = [];
  live.on("update", (_: Uint8Array, origin: unknown) => origins.push(origin));

  restoreDocument(live, Y.encodeStateAsUpdate(version), "restore");

  expect(origins).toEqual(["restore"]);
});
