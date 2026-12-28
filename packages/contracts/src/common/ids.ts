import { z } from "zod";

// Доски, пространства и файлы получают UUID в базе, пользователи — автоинкремент.
export const BoardIdSchema = z.uuid();

export type BoardId = z.infer<typeof BoardIdSchema>;

export const WorkspaceIdSchema = z.uuid();

export type WorkspaceId = z.infer<typeof WorkspaceIdSchema>;

export const FileIdSchema = z.uuid();

export type FileId = z.infer<typeof FileIdSchema>;

export const UserIdSchema = z.int().positive();

export const UserIdParamSchema = z
  .string()
  .regex(/^[0-9]+$/)
  .pipe(z.coerce.number())
  .pipe(UserIdSchema.max(2_147_483_647));

export type UserId = z.infer<typeof UserIdSchema>;

export const VersionIdSchema = z.uuid();

export type VersionId = z.infer<typeof VersionIdSchema>;

export const CommentThreadIdSchema = z.uuid();

export type CommentThreadId = z.infer<typeof CommentThreadIdSchema>;

export const CommentMessageIdSchema = z.uuid();

export type CommentMessageId = z.infer<typeof CommentMessageIdSchema>;
