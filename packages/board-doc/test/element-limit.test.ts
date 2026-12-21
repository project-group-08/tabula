import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { countElements, exceedsElementLimit } from "../src/element-limit.js";
import { BOARD_ELEMENTS_MAP } from "../src/layout.js";

function boardWith(ids: string[]) {
  const document = new Y.Doc();
  const elements = document.getMap<Y.Map<unknown>>(BOARD_ELEMENTS_MAP);
  document.transact(() => {
    for (const id of ids) elements.set(id, new Y.Map([["type", "rect"]]));
  });
  return document;
}

// Апдейт, который другой клиент сделал бы поверх того же документа.
function editOf(document: Y.Doc, edit: (elements: Y.Map<unknown>) => void) {
  const client = new Y.Doc();
  Y.applyUpdate(client, Y.encodeStateAsUpdate(document));
  const before = Y.encodeStateVector(client);
  client.transact(() => edit(client.getMap(BOARD_ELEMENTS_MAP)));
  const update = Y.encodeStateAsUpdate(client, before);
  client.destroy();
  return update;
}

describe("exceedsElementLimit", () => {
  it("пропускает апдейт в пределах лимита и правку существующих", () => {
    const document = boardWith(["a", "b"]);

    expect(countElements(document)).toBe(2);
    expect(
      exceedsElementLimit(
        document,
        editOf(document, (elements) => elements.set("c", new Y.Map())),
        3,
      ),
    ).toBe(false);
    expect(
      exceedsElementLimit(
        document,
        editOf(document, (elements) => elements.set("a", new Y.Map())),
        2,
      ),
    ).toBe(false);
  });

  it("отклоняет апдейт, после которого элементов больше лимита", () => {
    const document = boardWith(["a", "b"]);

    expect(
      exceedsElementLimit(
        document,
        editOf(document, (elements) => {
          elements.set("c", new Y.Map());
          elements.set("d", new Y.Map());
        }),
        3,
      ),
    ).toBe(true);
    expect(countElements(document)).toBe(2);
  });

  it("учитывает удаления в том же апдейте", () => {
    const document = boardWith(["a", "b"]);

    expect(
      exceedsElementLimit(
        document,
        editOf(document, (elements) => {
          elements.delete("a");
          elements.set("c", new Y.Map());
        }),
        2,
      ),
    ).toBe(false);
  });

  it("не разбирает апдейт, пока элементов с его байтами не больше лимита", () => {
    const document = boardWith(["a", "b"]);
    // Такой апдейт Yjs разобрать не сможет: если бы функция его разбирала, упала бы.
    const unparsable = new Uint8Array([0xff, 0xff, 0xff]);

    expect(exceedsElementLimit(document, unparsable, 5)).toBe(false);
  });

  it("опирается на то, что новых элементов в апдейте меньше, чем байтов", () => {
    const document = boardWith([]);
    const ids = Array.from({ length: 50 }, (_, index) => `${index}`);
    const update = editOf(document, (elements) => {
      for (const id of ids) elements.set(id, new Y.Map());
    });

    expect(update.byteLength).toBeGreaterThan(ids.length);
    expect(exceedsElementLimit(document, update, ids.length - 1)).toBe(true);
  });

  it("считает новым элементом возврат удалённого ключа", () => {
    const document = boardWith(["a", "b", "c"]);
    Y.applyUpdate(
      document,
      editOf(document, (elements) => elements.delete("c")),
    );

    expect(
      exceedsElementLimit(
        document,
        editOf(document, (elements) => {
          elements.set("c", new Y.Map());
          elements.set("d", new Y.Map());
        }),
        3,
      ),
    ).toBe(true);
  });

  it("считает элементы, которые достроит отложенный апдейт", () => {
    const document = boardWith(["a", "b"]);
    const client = new Y.Doc();
    Y.applyUpdate(client, Y.encodeStateAsUpdate(document));
    const updates: Uint8Array[] = [];
    client.on("update", (update: Uint8Array) => updates.push(update));
    client.getMap(BOARD_ELEMENTS_MAP).set("c", new Y.Map());
    client.getMap(BOARD_ELEMENTS_MAP).set("d", new Y.Map());
    const [first, second] = updates;
    Y.applyUpdate(document, second!);

    expect(document.store.pendingStructs).not.toBeNull();
    expect(exceedsElementLimit(document, first!, 3)).toBe(true);
  });

  it("не мешает удалять, когда доска уже больше лимита", () => {
    const document = boardWith(["a", "b", "c"]);

    expect(
      exceedsElementLimit(
        document,
        editOf(document, (elements) => elements.delete("a")),
        2,
      ),
    ).toBe(false);
  });
});
