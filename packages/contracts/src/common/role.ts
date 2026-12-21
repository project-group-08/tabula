import { z } from "zod";

// Роль считает модуль участников; доске она нужна, чтобы пускать правки и скрывать инструменты.
export const BoardRoleSchema = z.enum(["owner", "editor", "viewer"]);

export type BoardRole = z.infer<typeof BoardRoleSchema>;

export const BOARD_EDIT_ROLES = [
  "owner",
  "editor",
] as const satisfies readonly BoardRole[];

// Меняет ли роль документ доски. Наблюдатель документ не меняет, но комментирует (ADR-0020).
export function canEditBoard(role: BoardRole): boolean {
  return (BOARD_EDIT_ROLES as readonly BoardRole[]).includes(role);
}
