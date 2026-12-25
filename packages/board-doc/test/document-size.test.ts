import { expect, it } from "vitest";
import * as Y from "yjs";

import { exceedsDocumentSize } from "../src/document-size.js";
import { BOARD_ELEMENTS_MAP } from "../src/layout.js";

function textUpdate(document: Y.Doc, key: string, text: string) {
  const client = new Y.Doc();
  Y.applyUpdate(client, Y.encodeStateAsUpdate(document));
  const before = Y.encodeStateVector(client);
  client.getMap(BOARD_ELEMENTS_MAP).set(key, text);
  const update = Y.encodeStateAsUpdate(client, before);
  client.destroy();
  return update;
}

it("отклоняет апдейт, после которого документ больше лимита", () => {
  const document = new Y.Doc();
  Y.applyUpdate(document, textUpdate(document, "a", "x".repeat(600)));

  expect(
    exceedsDocumentSize(
      document,
      textUpdate(document, "b", "y".repeat(300)),
      1_000,
    ),
  ).toBe(false);
  expect(
    exceedsDocumentSize(
      document,
      textUpdate(document, "b", "y".repeat(600)),
      1_000,
    ),
  ).toBe(true);
});

it("разрешает уменьшать документ, который уже больше лимита", () => {
  const document = new Y.Doc();
  Y.applyUpdate(document, textUpdate(document, "a", "x".repeat(2_000)));

  expect(
    exceedsDocumentSize(document, textUpdate(document, "a", "x"), 1_000),
  ).toBe(false);
});

it("меряет копию с той же сборкой мусора, что у документа", () => {
  const document = new Y.Doc({ gc: false });
  Y.applyUpdate(document, textUpdate(document, "a", "x".repeat(2_000)));

  expect(
    exceedsDocumentSize(
      document,
      textUpdate(document, "a", "y".repeat(1_000)),
      2_500,
    ),
  ).toBe(true);
});
