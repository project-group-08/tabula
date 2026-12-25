import * as Y from "yjs";

// Склеивает снимок и журнал апдейтов в один апдейт. Через Y.Doc, а не Y.mergeUpdates:
// так сборка мусора Yjs выкидывает содержимое удалённого.
export function compactUpdates(updates: readonly Uint8Array[]): Uint8Array {
  const document = new Y.Doc();
  try {
    for (const update of updates) {
      Y.applyUpdate(document, update);
    }
    return Y.encodeStateAsUpdate(document);
  } finally {
    document.destroy();
  }
}

// Есть ли в апдейте записи или удаления, которых документ ещё не видел. Клиент при входе
// шлёт своё состояние целиком, и у наблюдателя оно обычно уже есть на сервере; новое
// значит, что клиент разошёлся с сервером.
export function hasUnknownItems(document: Y.Doc, update: Uint8Array): boolean {
  const missing = Y.diffUpdate(update, Y.encodeStateVector(document));
  const { structs, ds } = Y.decodeUpdate(missing);
  if (structs.length > 0) return true;

  const { pendingDs } = document.store;
  const applied = Y.createDeleteSetFromStructStore(document.store);
  const known = pendingDs
    ? Y.mergeDeleteSets([applied, Y.decodeUpdateV2(pendingDs).ds])
    : applied;
  for (const [client, deletes] of ds.clients) {
    const ranges = known.clients.get(client) ?? [];
    for (const { clock, len } of deletes) {
      if (!isDeleted(ranges, clock, len)) return true;
    }
  }
  return false;
}

function isDeleted(
  ranges: readonly { clock: number; len: number }[],
  clock: number,
  len: number,
) {
  let low = 0;
  let high = ranges.length - 1;
  while (low <= high) {
    const middle = (low + high) >>> 1;
    const range = ranges[middle]!;
    if (range.clock + range.len <= clock) low = middle + 1;
    else if (range.clock > clock) high = middle - 1;
    else return clock + len <= range.clock + range.len;
  }
  return false;
}
