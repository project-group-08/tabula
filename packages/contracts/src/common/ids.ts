import { z } from "zod";

// Доски, пространства и файлы получают UUID в базе, пользователи — автоинкремент.
export const BoardIdSchema = z.uuid();

export type BoardId = z.infer<typeof BoardIdSchema>;

export const WorkspaceIdSchema = z.uuid();

export type WorkspaceId = z.infer<typeof WorkspaceIdSchema>;

export const UserIdSchema = z.int().positive();

export type UserId = z.infer<typeof UserIdSchema>;

export const VersionIdSchema = z.uuid();

export type VersionId = z.infer<typeof VersionIdSchema>;
