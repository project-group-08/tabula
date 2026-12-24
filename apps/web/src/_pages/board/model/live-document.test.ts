import { describe, expect, it } from "vitest";

import { closeLiveDocument, openLiveDocument } from "./live-document";

describe("openLiveDocument", () => {
  it("связывает Awareness и стор присутствия с новым документом и закрывает их", () => {
    const live = openLiveDocument();
    expect(live.awareness.doc).toBe(live.document);
    expect(live.presence.getSnapshot()).toEqual([]);

    closeLiveDocument(live);

    expect(live.document.isDestroyed).toBe(true);
  });
});
