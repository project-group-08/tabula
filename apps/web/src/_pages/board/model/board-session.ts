import type { BoardRole } from "@tabula/contracts/common";
import { createContext, use } from "react";

// Кто и с какой ролью открыл доску. Значение одно на всю доску, поэтому лежит в
// контексте, а не идёт пропсами через каждый уровень.
export type BoardSession = {
  boardId: string;
  role: BoardRole;
  // Наблюдатель смотрит и комментирует, но не меняет документ (ADR-0020).
  readOnly: boolean;
  // id null, пока сессия не загрузилась или у гостя её нет.
  user: { id: number | null; name: string };
};

const BoardSessionContext = createContext<BoardSession | null>(null);

export const BoardSessionProvider = BoardSessionContext;

export function useBoardSession(): BoardSession {
  const session = use(BoardSessionContext);
  if (!session) throw new Error("useBoardSession требует BoardSessionProvider");
  return session;
}
