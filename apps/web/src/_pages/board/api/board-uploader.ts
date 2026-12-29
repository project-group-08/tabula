import {
  BOARD_IMAGE_MAX_PIXELS,
  FILE_MAX_SIZE,
  FILE_MIME_TYPES,
} from "@tabula/contracts/common";
import type { Uploader } from "apeiro";

import { ApiRequestError, uploadBoardFile } from "@/shared/api";

const megabytes = (bytes: number) => Math.round(bytes / (1024 * 1024));

const unsupported = "Такой формат файла на доску не загрузить";
const tooLarge = (kind: keyof typeof FILE_MAX_SIZE) =>
  `${kind === "image" ? "Картинка" : "Аудио"} больше ${megabytes(FILE_MAX_SIZE[kind])} МБ`;

function kindOf(mime: string) {
  for (const kind of ["image", "audio"] as const) {
    if ((FILE_MIME_TYPES[kind] as readonly string[]).includes(mime)) {
      return kind;
    }
  }
  return null;
}

// Почему файл не загрузится, или null. Проверяем до отправки: сервер отклонит такой
// файл так же, но только после того, как получит его целиком.
export function uploadProblem(file: Blob): string | null {
  const kind = kindOf(file.type);
  if (!kind) return unsupported;
  if (file.size > FILE_MAX_SIZE[kind]) return tooLarge(kind);
  return null;
}

function failureMessage(file: Blob, error: unknown) {
  if (error instanceof ApiRequestError) {
    if (error.status === 413) {
      const kind = kindOf(file.type);
      return kind ? tooLarge(kind) : unsupported;
    }
    if (error.status === 415) return unsupported;
    if (error.status === 422 && kindOf(file.type) === "image") {
      const pixels = BOARD_IMAGE_MAX_PIXELS.toLocaleString("ru-RU").replaceAll(
        "\u00a0",
        " ",
      );
      return `Слишком много пикселей. Максимум ${pixels} суммарно по всем кадрам`;
    }
    if (error.status === 429)
      return "Слишком много загрузок. Повторите попытку позже";
  }
  return "Не удалось загрузить файл";
}

// Файл ложится в хранилище API: object URL другие участники не открыли бы. Движок
// при ошибке загрузки только пишет в консоль, поэтому причину показываем сами.
export function createBoardUploader(
  boardId: string,
  onFailure: (message: string) => void,
): Uploader {
  return async (file) => {
    const problem = uploadProblem(file);
    if (problem) {
      onFailure(problem);
      throw new Error(problem);
    }
    try {
      return (await uploadBoardFile(boardId, file)).url;
    } catch (error) {
      onFailure(failureMessage(file, error));
      throw error;
    }
  };
}
