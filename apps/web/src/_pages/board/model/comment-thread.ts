import type { CommentThread } from "@tabula/contracts/http/comments";

import type { BoardSession } from "./board-session";

type Person = CommentThread["createdBy"];

// Те же правила, что у сервера (ADR-0020): редактор меняет любые ветки, наблюдатель
// только свои. Проверка здесь нужна только интерфейсу.
export function canManageThread(
  thread: CommentThread,
  { readOnly, user }: Pick<BoardSession, "readOnly" | "user">,
) {
  return !readOnly || (user.id !== null && thread.createdBy.id === user.id);
}

// Кто в значке ветки, как в Figma: автор и до двух последних ответивших, по порядку.
export function pinPeople(
  thread: CommentThread,
  limit = 3,
): [Person, ...Person[]] {
  const author = thread.createdBy;
  const others: Person[] = [];
  for (const { author: person } of [...thread.messages].reverse()) {
    if (others.length === limit - 1) break;
    if (person.id === author.id || others.some(({ id }) => id === person.id))
      continue;
    others.push(person);
  }
  return [author, ...others.reverse()];
}

// Когда в ветке писали последний раз. Когда её отметили решённой, сервер не хранит:
// списки решённых сортируем по этому времени.
export function lastActivityAt(thread: CommentThread) {
  return thread.messages.at(-1)?.createdAt ?? thread.createdAt;
}
