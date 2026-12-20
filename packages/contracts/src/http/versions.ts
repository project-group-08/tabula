import { z } from "zod";

import { BoardIdSchema, VersionIdSchema } from "../common/ids.js";
import { UserSummarySchema } from "../common/user.js";

// Ответ GET /boards/:id/versions. Сам снимок отдаёт
// GET /boards/:id/versions/:versionId/snapshot двоичным апдейтом Yjs.
export const BoardVersionSchema = z.object({
  id: VersionIdSchema,
  boardId: BoardIdSchema,
  createdAt: z.iso.datetime(),
  // Кто больше всех правил с прошлой версии; null, если правок участников не было.
  // Тот же человек идёт первым в editors; поле оставлено для старых вкладок.
  author: UserSummarySchema.nullable(),
  // Все, кто правил доску с прошлой версии, от самого активного. Старый сервер поля
  // не присылает: тогда список пустой.
  editors: z.array(UserSummarySchema).default([]),
});

export type BoardVersion = z.infer<typeof BoardVersionSchema>;

export const BoardVersionPageSchema = z.object({
  items: z.array(BoardVersionSchema),
  nextCursor: VersionIdSchema.nullable(),
});

export type BoardVersionPage = z.infer<typeof BoardVersionPageSchema>;

export const BoardVersionPageQuerySchema = z.object({
  cursor: VersionIdSchema.optional(),
});

export type BoardVersionPageQuery = z.infer<typeof BoardVersionPageQuerySchema>;
