import { z } from "zod";

import { BoardIdSchema, FileIdSchema } from "../common/ids.js";
import { FILE_MAX_SIZE, FILE_MIME_TYPES } from "../common/limits.js";

export const FileKindSchema = z.enum(["image", "audio"]);

export type FileKind = z.infer<typeof FileKindSchema>;

export const ImageMimeSchema = z.enum(FILE_MIME_TYPES.image);
export const AudioMimeSchema = z.enum(FILE_MIME_TYPES.audio);

export const FileMimeSchema = z.enum([
  ...FILE_MIME_TYPES.image,
  ...FILE_MIME_TYPES.audio,
]);

export type FileMime = z.infer<typeof FileMimeSchema>;

// Файл приходит в multipart, поэтому схема проверяет то, что о нём известно до записи.
// Лимит размера у картинок и аудио разный, отсюда две ветки.
export const UploadFileMetaSchema = z.union([
  z.object({
    mime: ImageMimeSchema,
    size: z.int().positive().max(FILE_MAX_SIZE.image),
  }),
  z.object({
    mime: AudioMimeSchema,
    size: z.int().positive().max(FILE_MAX_SIZE.audio),
  }),
]);

export type UploadFileMeta = z.infer<typeof UploadFileMetaSchema>;

// Ответ POST /boards/:id/files. Адрес выдаёт сервер, чтобы место хранения можно было
// сменить без правки контракта.
export const BoardFileSchema = z.object({
  id: FileIdSchema,
  boardId: BoardIdSchema,
  kind: FileKindSchema,
  mime: FileMimeSchema,
  size: z.int().positive(),
  // Имя, с которым файл загрузили: подпись у аудио и имя при скачивании.
  name: z.string().max(255),
  url: z.string().min(1),
  createdAt: z.iso.datetime(),
});

export type BoardFile = z.infer<typeof BoardFileSchema>;
