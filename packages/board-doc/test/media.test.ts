import { expect, it } from "vitest";
import * as Y from "yjs";

import { mediaSources, replaceMediaSources } from "../src/media.js";

function boardWithMedia() {
  const document = new Y.Doc();
  const elements = document.getMap("apeiro:elements");
  const add = (id: string, fields: Record<string, unknown>) =>
    elements.set(id, new Y.Map(Object.entries(fields)));
  add("image", { x: 10, media: { source: "/a", naturalWidth: 640 } });
  add("same", { media: { source: "/a" } });
  add("audio", { media: { source: "/b", peaks: [0.5] } });
  add("sticky", { text: "Идея" });
  add("broken", { media: { source: 1 } });
  elements.set("plain", "не карта");
  return document;
}

it("собирает адреса медиа без повторов и терпит чужие записи", () => {
  expect([...mediaSources(boardWithMedia())].sort()).toEqual(["/a", "/b"]);
});

it("меняет только заданные адреса и сохраняет остальные поля", () => {
  const document = boardWithMedia();
  const before = document.getMap("apeiro:elements").toJSON();

  const origins: unknown[] = [];
  document.on("afterTransaction", ({ origin }: Y.Transaction) =>
    origins.push(origin),
  );

  replaceMediaSources(document, new Map([["/a", "/copy"]]), "copy");

  expect(origins).toEqual(["copy"]);

  expect(document.getMap("apeiro:elements").toJSON()).toEqual({
    ...before,
    image: { x: 10, media: { source: "/copy", naturalWidth: 640 } },
    same: { media: { source: "/copy" } },
  });
});
