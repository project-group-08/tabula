import { expect, it } from "vitest";
import * as Y from "yjs";

import { documentFromSnapshot } from "../src/snapshot.js";

it("собирает документ из снимка версии", () => {
  const source = new Y.Doc();
  source.getMap("apeiro:elements").set("sticky", "Идея");

  const document = documentFromSnapshot(Y.encodeStateAsUpdate(source));

  expect(document.getMap("apeiro:elements").get("sticky")).toBe("Идея");
});

it("не принимает повреждённый снимок", () => {
  expect(() => documentFromSnapshot(new Uint8Array([255, 255, 255]))).toThrow(
    Error,
  );
});
