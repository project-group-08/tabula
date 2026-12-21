import { z } from "zod";

import {
  BoardIdSchema,
  CommentMessageIdSchema,
  CommentThreadIdSchema,
} from "../common/ids.js";
import { COMMENT_TEXT_MAX_LENGTH } from "../common/limits.js";
import { hasNoNullChar } from "../common/text.js";
import { UserSummarySchema } from "../common/user.js";

const CoordinateSchema = z.number().finite();

// Значок держится за элемент со смещением от него. Координаты на доске нужны,
// если элемента нет или его удалили.
export const CommentAnchorSchema = z.object({
  elementId: z.string().min(1).max(100).refine(hasNoNullChar).nullable(),
  dx: CoordinateSchema,
  dy: CoordinateSchema,
  x: CoordinateSchema,
  y: CoordinateSchema,
});

export type CommentAnchor = z.infer<typeof CommentAnchorSchema>;

export const CommentTextSchema = z
  .string()
  .trim()
  .min(1)
  .max(COMMENT_TEXT_MAX_LENGTH)
  .refine(hasNoNullChar);

export const CommentMessageSchema = z.object({
  id: CommentMessageIdSchema,
  author: UserSummarySchema,
  text: CommentTextSchema,
  createdAt: z.iso.datetime(),
  // Сообщение той же ветки, на которое отвечают. Поле добавлено позже: старый бэк его
  // не присылает, поэтому оно необязательное; null значит «ответ всей ветке».
  replyToId: CommentMessageIdSchema.nullish(),
  // Когда автор правил текст; null — не правил. Поле тоже добавлено позже.
  editedAt: z.iso.datetime().nullish(),
});

export type CommentMessage = z.infer<typeof CommentMessageSchema>;

export const CommentThreadSchema = z.object({
  id: CommentThreadIdSchema,
  boardId: BoardIdSchema,
  anchor: CommentAnchorSchema,
  createdBy: UserSummarySchema,
  resolved: z.boolean(),
  createdAt: z.iso.datetime(),
  messages: z.array(CommentMessageSchema),
});

export type CommentThread = z.infer<typeof CommentThreadSchema>;

// Тело POST /boards/:id/comments. Id выдаёт клиент: повтор запроса после
// обрыва не создаёт вторую ветку.
export const CreateCommentThreadSchema = z.object({
  id: CommentThreadIdSchema,
  messageId: CommentMessageIdSchema,
  anchor: CommentAnchorSchema,
  text: CommentTextSchema,
});

export type CreateCommentThread = z.infer<typeof CreateCommentThreadSchema>;

// Тело POST /boards/:id/comments/:threadId/messages; id тоже от клиента.
export const CreateCommentMessageSchema = z.object({
  id: CommentMessageIdSchema,
  text: CommentTextSchema,
  // Ответ на сообщение этой же ветки; бэк проверяет, что оно в ней есть.
  replyToId: CommentMessageIdSchema.optional(),
});

export type CreateCommentMessage = z.infer<typeof CreateCommentMessageSchema>;

// Тело PATCH /boards/:id/comments/:threadId/messages/:messageId: автор правит текст.
export const UpdateCommentMessageSchema = z.object({
  text: CommentTextSchema,
});

export type UpdateCommentMessage = z.infer<typeof UpdateCommentMessageSchema>;

// Тело PATCH /boards/:id/comments/:threadId: отметка «Решено» и перенос значка.
// Оба поля необязательные, но хотя бы одно нужно; старый клиент шлёт только resolved.
export const UpdateCommentThreadSchema = z
  .object({
    resolved: z.boolean().optional(),
    anchor: CommentAnchorSchema.optional(),
  })
  .refine((body) => body.resolved !== undefined || body.anchor !== undefined, {
    message: "Нужно resolved или anchor",
  });

export type UpdateCommentThread = z.infer<typeof UpdateCommentThreadSchema>;
