import * as Y from "yjs";

// Документ доски из снимка версии: двоичного апдейта Yjs, который отдаёт сервер.
// Документ принадлежит вызывающему: без провайдера его можно не уничтожать.
export function documentFromSnapshot(snapshot: Uint8Array): Y.Doc {
  const document = new Y.Doc();
  try {
    Y.applyUpdate(document, snapshot);
    return document;
  } catch (error) {
    document.destroy();
    throw error;
  }
}
