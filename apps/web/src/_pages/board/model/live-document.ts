import { createBoardDocument } from "@tabula/board-doc";
import { useEffect, useState } from "react";
import { Awareness } from "y-protocols/awareness";
import type * as Y from "yjs";

import { createPresenceStore, type PresenceStore } from "./presence-store";

export type LiveDocument = {
  document: Y.Doc;
  awareness: Awareness;
  presence: PresenceStore;
};

export function openLiveDocument(): LiveDocument {
  const document = createBoardDocument();
  const awareness = new Awareness(document);
  return { document, awareness, presence: createPresenceStore(awareness) };
}

export function closeLiveDocument({
  document,
  awareness,
  presence,
}: LiveDocument) {
  presence.destroy();
  awareness.destroy();
  document.destroy();
}

export type LiveSession = LiveDocument & { attempt: number };

// Документ и Awareness создаём сами: участники движка (board.presence) без роли, которую
// подписывает сервер, а списку участников и замкам она нужна, поэтому у них свой стор над
// той же Awareness. Новая попытка подключения — новый документ: после отказа сервера
// старый выбрасываем вместе со стеком отмены.
export function useLiveDocument(): [LiveSession, () => void] {
  const [live, setLive] = useState<LiveSession>(() => ({
    attempt: 0,
    ...openLiveDocument(),
  }));

  useEffect(() => {
    cancelClose(live);
    // StrictMode снимает и сразу ставит эффект заново: закрываем через такт, чтобы
    // повторный запуск успел отменить закрытие живого документа.
    return () => {
      closing.set(
        live,
        setTimeout(() => closeLiveDocument(live)),
      );
    };
  }, [live]);

  const reopen = () =>
    setLive((current) => ({
      attempt: current.attempt + 1,
      ...openLiveDocument(),
    }));

  return [live, reopen];
}

const closing = new WeakMap<LiveDocument, ReturnType<typeof setTimeout>>();

function cancelClose(live: LiveDocument) {
  clearTimeout(closing.get(live));
  closing.delete(live);
}
