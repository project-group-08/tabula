import { NotFoundException } from "@nestjs/common";
import { BOARD_ELEMENTS_MAX } from "@tabula/contracts/common";

export class BoardSyncError extends Error {}

export class ReadOnlyBoardError extends BoardSyncError {
  constructor() {
    super("Наблюдатель не может менять доску");
  }
}

export class ElementLimitError extends BoardSyncError {
  constructor() {
    super(`На доске не больше ${BOARD_ELEMENTS_MAX} элементов`);
  }
}

export class DocumentLimitError extends BoardSyncError {
  constructor() {
    super("Доска слишком большая");
  }
}

export function clientMessage(error: unknown): string {
  if (error instanceof BoardSyncError) return error.message;
  if (error instanceof NotFoundException) return "Доска не найдена";
  return "Ошибка синхронизации";
}
