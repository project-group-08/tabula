import * as Y from "yjs";

import { BOARD_ELEMENTS_MAP } from "./layout.js";

export function mediaSources(document: Y.Doc): Set<string> {
  const sources = new Set<string>();
  for (const { media } of mediaElements(document)) {
    sources.add(media.source);
  }
  return sources;
}

export function replaceMediaSources(
  document: Y.Doc,
  replacements: ReadonlyMap<string, string>,
  origin: unknown,
) {
  document.transact(() => {
    for (const { element, media } of mediaElements(document)) {
      const source = replacements.get(media.source);
      if (source !== undefined) {
        element.set("media", { ...media, source });
      }
    }
  }, origin);
}

function mediaElements(document: Y.Doc) {
  const found: { element: Y.Map<unknown>; media: { source: string } }[] = [];
  for (const element of document.getMap(BOARD_ELEMENTS_MAP).values()) {
    if (!(element instanceof Y.Map)) continue;
    const media: unknown = element.get("media");
    if (hasSource(media)) found.push({ element, media });
  }
  return found;
}

function hasSource(media: unknown): media is { source: string } {
  return (
    typeof media === "object" &&
    media !== null &&
    "source" in media &&
    typeof media.source === "string"
  );
}
