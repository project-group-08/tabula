import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { canEditBoard } from "@tabula/contracts/common";
import type {
  BoardVersion,
  BoardVersionPage,
} from "@tabula/contracts/http/versions";

import { toUserSummary } from "../../common/user-summary.js";
import { type BoardAccess, BoardsService } from "../boards/boards.service.js";
import {
  BoardDocumentStore,
  type StoredVersionWithEditors,
} from "../boards/sync/board-document.store.js";
import { BoardRoomsService } from "../boards/sync/board-rooms.service.js";

const PAGE_SIZE = 50;

@Injectable()
export class VersionsService {
  constructor(
    @Inject(BoardDocumentStore) private readonly store: BoardDocumentStore,
    @Inject(BoardRoomsService) private readonly rooms: BoardRoomsService,
    @Inject(BoardsService) private readonly boards: BoardsService,
  ) {}

  async list(
    { board, permanentRole }: BoardAccess,
    cursor: string | undefined,
  ): Promise<BoardVersionPage> {
    if (!permanentRole)
      throw new ForbiddenException("Нет доступа к истории доски");
    const versions = await this.store.listVersions(
      board.id,
      cursor,
      PAGE_SIZE + 1,
    );
    const items = versions.slice(0, PAGE_SIZE);
    return {
      items: items.map((version) => toBoardVersion(board.id, version)),
      nextCursor:
        versions.length > PAGE_SIZE ? (items.at(-1)?.id ?? null) : null,
    };
  }

  async snapshot({ board, permanentRole }: BoardAccess, versionId: string) {
    if (!permanentRole)
      throw new ForbiddenException("Нет доступа к истории доски");
    const version = await this.store.loadVersion(board.id, versionId);
    if (!version) {
      throw new NotFoundException("Версия не найдена");
    }
    return version.snapshot;
  }

  restore(access: BoardAccess, versionId: string) {
    if (!access.permanentRole || !canEditBoard(access.permanentRole))
      throw new ForbiddenException(
        "Недостаточно прав для восстановления версии",
      );
    return this.rooms.restoreVersion(
      access.board.id,
      versionId,
      access.user,
      (write) => this.boards.withEditAccess(access, "permanent", write),
    );
  }
}

function toBoardVersion(
  boardId: string,
  version: StoredVersionWithEditors,
): BoardVersion {
  return {
    id: version.id,
    boardId,
    createdAt: version.createdAt.toISOString(),
    author: version.author ? toUserSummary(version.author) : null,
    editors: version.editors.map(toUserSummary),
  };
}
