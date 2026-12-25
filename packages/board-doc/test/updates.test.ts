import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { BOARD_ELEMENTS_MAP } from "../src/layout.js";
import { compactUpdates, hasUnknownItems } from "../src/updates.js";

function updatesOf(edit: (elements: Y.Map<unknown>) => void) {
  const document = new Y.Doc();
  const updates: Uint8Array[] = [];
  document.on("update", (update: Uint8Array) => updates.push(update));
  edit(document.getMap(BOARD_ELEMENTS_MAP));
  return { document, updates };
}

describe("compactUpdates", () => {
  it("собирает журнал в одно состояние документа", () => {
    const { document, updates } = updatesOf((elements) => {
      elements.set("a", "стикер");
      elements.set("b", "фигура");
      elements.delete("a");
    });

    const compacted = new Y.Doc();
    Y.applyUpdate(compacted, compactUpdates(updates));

    expect(compacted.getMap(BOARD_ELEMENTS_MAP).toJSON()).toEqual(
      document.getMap(BOARD_ELEMENTS_MAP).toJSON(),
    );
  });

  it("выкидывает содержимое удалённого", () => {
    const { updates } = updatesOf((elements) => {
      elements.set("a", "x".repeat(10_000));
      elements.delete("a");
    });

    expect(compactUpdates(updates).byteLength).toBeLessThan(1000);
  });

  it("на пустом журнале даёт пустой документ", () => {
    const empty = new Y.Doc();
    Y.applyUpdate(empty, compactUpdates([]));

    expect(empty.getMap(BOARD_ELEMENTS_MAP).size).toBe(0);
  });
});

describe("hasUnknownItems", () => {
  it("не видит нового в состоянии, которое документ уже знает", () => {
    const { document } = updatesOf((elements) => elements.set("a", 1));
    const copy = new Y.Doc();
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(document));

    expect(hasUnknownItems(document, Y.encodeStateAsUpdate(copy))).toBe(false);
  });

  it("находит запись, которой нет на сервере", () => {
    const { document } = updatesOf((elements) => elements.set("a", 1));
    const client = new Y.Doc();
    Y.applyUpdate(client, Y.encodeStateAsUpdate(document));
    client.getMap(BOARD_ELEMENTS_MAP).set("b", 2);

    expect(hasUnknownItems(document, Y.encodeStateAsUpdate(client))).toBe(true);
  });

  it("находит удаление, которого нет на сервере, и пропускает известное", () => {
    const { document } = updatesOf((elements) => {
      elements.set("a", 1);
      elements.set("b", 2);
    });
    document.getMap(BOARD_ELEMENTS_MAP).delete("b");
    const client = new Y.Doc();
    Y.applyUpdate(client, Y.encodeStateAsUpdate(document));

    expect(hasUnknownItems(document, Y.encodeStateAsUpdate(client))).toBe(
      false,
    );

    client.getMap(BOARD_ELEMENTS_MAP).delete("a");
    expect(hasUnknownItems(document, Y.encodeStateAsUpdate(client))).toBe(true);
  });

  it("не считает новым удаление, которое документ ждёт или уже применил", () => {
    const { updates } = updatesOf((elements) => {
      elements.set("a", 1);
      elements.delete("a");
    });
    const [inserted, deleted] = updates;
    const document = new Y.Doc();
    Y.applyUpdate(document, deleted!);
    const viewer = new Y.Doc();
    Y.applyUpdate(viewer, Y.encodeStateAsUpdate(document));

    expect(hasUnknownItems(document, deleted!)).toBe(false);
    expect(hasUnknownItems(document, Y.encodeStateAsUpdate(viewer))).toBe(
      false,
    );

    Y.applyUpdate(document, inserted!);
    expect(hasUnknownItems(document, deleted!)).toBe(false);
    expect(hasUnknownItems(document, Y.encodeStateAsUpdate(viewer))).toBe(
      false,
    );
  });
});
