import * as Y from "yjs";

export function exceedsDocumentSize(
  document: Y.Doc,
  update: Uint8Array,
  max: number,
): boolean {
  const before = Y.encodeStateAsUpdate(document);
  const copy = new Y.Doc({ gc: document.gc, gcFilter: document.gcFilter });
  try {
    Y.applyUpdate(copy, before);
    Y.applyUpdate(copy, update);
    const after = Y.encodeStateAsUpdate(copy).byteLength;
    return after > max && after > before.byteLength;
  } finally {
    copy.destroy();
  }
}
