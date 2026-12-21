import * as Y from "yjs";

// Восстанавливает содержимое версии обычной правкой поверх живого документа (ADR-0019):
// изменившиеся записи корневых карт заменяются копиями из версии, лишние удаляются,
// неизменные остаются нетронутыми. Корни документа Apeiro — Y.Map.
export function restoreDocument(
  live: Y.Doc,
  snapshot: Uint8Array,
  origin: unknown,
) {
  const version = new Y.Doc();
  try {
    Y.applyUpdate(version, snapshot);
    const roots = new Set([...live.share.keys(), ...version.share.keys()]);

    live.transact(() => {
      for (const name of roots) {
        const target = live.getMap<unknown>(name);
        const source = version.getMap<unknown>(name);
        // Список ключей копируем: удаление во время обхода сбило бы итератор карты.
        for (const key of Array.from(target.keys())) {
          if (!source.has(key)) {
            target.delete(key);
          }
        }
        for (const [key, value] of source) {
          if (!sameContent(target.get(key), value)) {
            target.set(key, copy(value));
          }
        }
      }
    }, origin);
  } finally {
    version.destroy();
  }
}

function copy(value: unknown) {
  return value instanceof Y.AbstractType ? value.clone() : value;
}

function sameContent(left: unknown, right: unknown) {
  return JSON.stringify(serialize(left)) === JSON.stringify(serialize(right));
}

// toJSON у Y.Text теряет оформление, поэтому текст сравниваем по delta.
function serialize(value: unknown): unknown {
  if (value instanceof Y.Text) {
    return { text: value.toDelta() as unknown };
  }
  if (value instanceof Y.Map) {
    return Object.fromEntries(
      [...(value as Y.Map<unknown>).entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, serialize(item)]),
    );
  }
  if (value instanceof Y.Array) {
    return (value as Y.Array<unknown>).toArray().map(serialize);
  }
  if (value instanceof Y.AbstractType) {
    return value.toJSON() as unknown;
  }
  if (value instanceof Uint8Array) {
    return [...value];
  }
  return value;
}
