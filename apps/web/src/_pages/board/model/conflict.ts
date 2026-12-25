import { isShape, type BoardElement, type SceneChanges } from "apeiro";

const TITLE_LENGTH = 40;

// Название блока в уведомлении: начало его текста, иначе общее слово.
export function elementTitle(element: BoardElement): string | null {
  if (!isShape(element) || !element.text) return null;
  const text = element.text.runs
    .map((run) => run.text)
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return null;
  return text.length > TITLE_LENGTH
    ? `${text.slice(0, TITLE_LENGTH - 1)}…`
    : text;
}

export type RemoteDeletion = {
  // Что удалил другой участник, в виде до удаления: этим «Вернуть» восстановит их.
  elements: BoardElement[];
  // Тот из них, который правил этот пользователь.
  target: BoardElement;
};

// Чужое удаление того, что сейчас правит этот пользователь. Удаления своих правок и
// отмены сюда не попадают: у них нет метки remote.
export function remoteDeletion(
  changes: Pick<SceneChanges, "origin" | "removed" | "previous">,
  mine: ReadonlySet<string>,
): RemoteDeletion | null {
  if (changes.origin !== "remote" || changes.removed.length === 0) return null;
  const elements = changes.removed
    .map((id) => changes.previous.get(id))
    .filter((element): element is BoardElement => element !== undefined);
  const target = elements.find((element) => mine.has(element.id));
  if (!target) return null;
  return { elements, target };
}

export function deletionTitle(target: BoardElement) {
  const title = elementTitle(target);
  return title ? `Участник удалил блок «${title}»` : "Участник удалил блок";
}
