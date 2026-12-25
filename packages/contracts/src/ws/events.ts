import { z } from "zod";

import {
  BoardIdSchema,
  CommentThreadIdSchema,
  VersionIdSchema,
} from "../common/ids.js";
import { BoardRoleSchema } from "../common/role.js";
import { UserSummarySchema } from "../common/user.js";
import { BoardTitleSchema } from "../http/boards.js";
import { CommentThreadSchema } from "../http/comments.js";

// События проекта в namespace /events (ADR-0021). Документ доски идёт
// отдельным сокетом Apeiro (ADR-0018).
export const BOARD_EVENTS_NAMESPACE = "/events";

// Тело board:subscribe, board:unsubscribe и board:resumed.
export const BoardSubscriptionSchema = z.object({
  boardId: BoardIdSchema,
});

export type BoardSubscription = z.infer<typeof BoardSubscriptionSchema>;

// Подтверждение board:subscribe: роль на доске или причина отказа.
export const BoardSubscriptionReplySchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), role: BoardRoleSchema }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);

export type BoardSubscriptionReply = z.infer<
  typeof BoardSubscriptionReplySchema
>;

// role: null значит «доступ отозван»: клиент закрывает доску.
export const AccessChangedSchema = z.object({
  boardId: BoardIdSchema,
  role: BoardRoleSchema.nullable(),
});

export type AccessChanged = z.infer<typeof AccessChangedSchema>;

export const BoardMetaChangedSchema = z.object({
  boardId: BoardIdSchema,
  title: BoardTitleSchema,
});

export type BoardMetaChanged = z.infer<typeof BoardMetaChangedSchema>;

// Сигнал обновить список версий; сам список клиент берёт по REST.
export const BoardVersionCreatedSchema = z.object({
  boardId: BoardIdSchema,
});

export type BoardVersionCreated = z.infer<typeof BoardVersionCreatedSchema>;

export const BoardVersionRestoredSchema = z.object({
  boardId: BoardIdSchema,
  versionId: VersionIdSchema,
  versionCreatedAt: z.iso.datetime(),
  restoredBy: UserSummarySchema,
});

export type BoardVersionRestored = z.infer<typeof BoardVersionRestoredSchema>;

// Ветка целиком: клиент кладёт её в кэш через setQueryData.
export const CommentChangedSchema = z.object({
  boardId: BoardIdSchema,
  thread: CommentThreadSchema,
});

export type CommentChanged = z.infer<typeof CommentChangedSchema>;

// Автор удалил ветку вместе с ответами: клиент убирает её из кэша.
export const CommentDeletedSchema = z.object({
  boardId: BoardIdSchema,
  threadId: CommentThreadIdSchema,
});

export type CommentDeleted = z.infer<typeof CommentDeletedSchema>;

export interface BoardEventsClientToServerEvents {
  "board:subscribe": (
    message: BoardSubscription,
    reply: (reply: BoardSubscriptionReply) => void,
  ) => void;
  "board:unsubscribe": (message: BoardSubscription) => void;
}

export interface BoardEventsServerToClientEvents {
  "access:changed": (message: AccessChanged) => void;
  "board:meta-changed": (message: BoardMetaChanged) => void;
  "board:resumed": (message: BoardSubscription) => void;
  "board:version-created": (message: BoardVersionCreated) => void;
  "board:version-restored": (message: BoardVersionRestored) => void;
  "comment:changed": (message: CommentChanged) => void;
  "comment:deleted": (message: CommentDeleted) => void;
}
