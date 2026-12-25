import { z } from "zod";

import { BoardIdSchema, WorkspaceIdSchema } from "../common/ids.js";
import { BOARD_TITLE_MAX_LENGTH } from "../common/limits.js";
import { BoardRoleSchema } from "../common/role.js";
import { hasNoNullChar } from "../common/text.js";
import { UserSummarySchema } from "../common/user.js";

export const BoardTitleSchema = z
  .string()
  .trim()
  .min(1)
  .max(BOARD_TITLE_MAX_LENGTH)
  .refine(hasNoNullChar);

// Ответ GET /boards/:id. Документ доски сюда не входит: он приходит по сокету.
export const BoardSchema = z.object({
  id: BoardIdSchema,
  workspaceId: WorkspaceIdSchema,
  title: BoardTitleSchema,
  role: BoardRoleSchema,
  updatedAt: z.iso.datetime(),
});

export type Board = z.infer<typeof BoardSchema>;

// Тело POST /workspaces/:workspaceId/boards. id выдаёт клиент: повтор запроса вернёт ту
// же доску, а не создаст вторую.
export const CreateBoardSchema = z.object({
  id: BoardIdSchema,
  title: BoardTitleSchema,
});

export type CreateBoard = z.infer<typeof CreateBoardSchema>;

// Тело PATCH /boards/:id.
export const UpdateBoardSchema = z.object({
  title: BoardTitleSchema,
});

export type UpdateBoard = z.infer<typeof UpdateBoardSchema>;

// Какие доски пространства показать: все доступные, созданные мной или чужие.
export const BoardListFilterSchema = z.enum(["all", "mine", "shared"]);

export type BoardListFilter = z.infer<typeof BoardListFilterSchema>;

export const BoardListSortSchema = z.enum(["updated", "created", "title"]);

export type BoardListSort = z.infer<typeof BoardListSortSchema>;

export const BoardListChangedSchema = z.enum(["any", "day", "week", "month"]);

export type BoardListChanged = z.infer<typeof BoardListChangedSchema>;

// Запрос GET /workspaces/:workspaceId/boards. q ищет по названию без учёта регистра.
export const BoardListQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(BOARD_TITLE_MAX_LENGTH)
    .refine(hasNoNullChar)
    .optional(),
  filter: BoardListFilterSchema.default("all"),
  sort: BoardListSortSchema.default("updated"),
  changed: BoardListChangedSchema.default("any"),
  cursor: BoardIdSchema.optional(),
});

export type BoardListQuery = z.infer<typeof BoardListQuerySchema>;

export const BoardListItemSchema = BoardSchema.extend({
  createdAt: z.iso.datetime(),
  createdBy: UserSummarySchema,
});

export type BoardListItem = z.infer<typeof BoardListItemSchema>;

export const BoardListPageSchema = z.object({
  items: z.array(BoardListItemSchema),
  nextCursor: BoardIdSchema.nullable(),
});

export type BoardListPage = z.infer<typeof BoardListPageSchema>;

// Тело POST /boards/:id/copy. id копии выдаёт клиент, как при создании: повтор
// запроса вернёт ту же копию. Без title копия называется «<название> (копия)».
export const CopyBoardSchema = z.object({
  id: BoardIdSchema,
  title: BoardTitleSchema.optional(),
});

export type CopyBoard = z.infer<typeof CopyBoardSchema>;

export const TrashedBoardSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  deletedAt: z.iso.datetime(),
});

export const WorkspaceBoardTrashSchema = z.object({
  boards: z.array(TrashedBoardSchema),
});

export type WorkspaceBoardTrash = z.infer<typeof WorkspaceBoardTrashSchema>;
