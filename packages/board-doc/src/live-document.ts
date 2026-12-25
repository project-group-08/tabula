import * as Y from "yjs";

// Живой документ доски для движка. Один на подключение: после отказа сервера клиент
// выбрасывает его и входит заново с новым (ADR-0005).
export function createBoardDocument(): Y.Doc {
  return new Y.Doc();
}
