import { randomUUID } from "node:crypto";

import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  documentFromSnapshot,
  mediaSources,
  replaceMediaSources,
} from "@tabula/board-doc";
import {
  BOARD_DOCUMENT_MAX_BYTES,
  BOARD_LIST_PAGE_SIZE,
  BOARD_TITLE_MAX_LENGTH,
  type BoardRole,
  type UserSummary,
} from "@tabula/contracts/common";
import type {
  Board,
  BoardListItem,
  BoardListPage,
  BoardListQuery,
  CopyBoard,
  CreateBoard,
  WorkspaceBoardTrash,
} from "@tabula/contracts/http/boards";
import * as Y from "yjs";

import { toUserSummary } from "../../common/user-summary.js";
import { Prisma } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { AssetsService } from "../files/assets.service.js";
import { BoardAccessNotifier } from "./access/board-access.notifier.js";
import { BoardAccessPolicy } from "./access/board-access.policy.js";
import { BoardEventsService } from "./events/board-events.service.js";
import { BoardDocumentStore } from "./sync/board-document.store.js";

const boardSelect = {
  id: true,
  workspace_id: true,
  title: true,
  created_by: true,
  updated_at: true,
} as const;

const boardWithTrashSelect = { ...boardSelect, deleted_at: true } as const;

export type BoardRecord = {
  id: string;
  workspace_id: string;
  title: string;
  created_by: number;
  updated_at: Date;
};

type BoardWithTrashRecord = BoardRecord & { deleted_at: Date | null };

type BoardContent = { state: Uint8Array | null; assetIds: string[] };

export type BoardAccess = {
  user: UserSummary;
  board: BoardRecord;
  role: BoardRole;
};

@Injectable()
export class BoardsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(BoardAccessPolicy) private readonly policy: BoardAccessPolicy,
    @Inject(BoardEventsService) private readonly events: BoardEventsService,
    @Inject(BoardDocumentStore) private readonly store: BoardDocumentStore,
    @Inject(BoardAccessNotifier) private readonly notifier: BoardAccessNotifier,
    @Inject(AssetsService) private readonly assets: AssetsService,
  ) {}

  async getAccess(user: UserSummary, boardId: string): Promise<BoardAccess> {
    const board = await this.prisma.board.findFirst({
      where: { id: boardId, deleted_at: null },
      select: boardSelect,
    });
    const role = board ? await this.policy.getRole(user.id, board) : null;

    // Без доступа отвечаем так же, как на несуществующую доску: id чужих досок не раскрываем.
    if (!board || !role) {
      throw boardNotFound();
    }

    return { user, board, role };
  }

  // Повтор с тем же id возвращает уже созданную доску: клиент мог не получить ответ.
  // TODO(решение): можно ли создать доску с id доски, удалённой навсегда? Сейчас можно,
  // и запрос или отложенная запись, начатые на старой доске, попадут в новую.
  create(
    user: UserSummary,
    workspaceId: string,
    body: CreateBoard,
  ): Promise<Board> {
    return this.insertBoard(user, workspaceId, body);
  }

  // Копия берёт сохранённый документ: каждая правка пишется в базу до рассылки, так что
  // в нём уже всё, что видят участники. Комментарии и версии не копируем.
  copy({ user, board }: BoardAccess, body: CopyBoard): Promise<Board> {
    return this.insertBoard(
      user,
      board.workspace_id,
      { id: body.id, title: body.title ?? copyTitle(board.title) },
      async () => {
        const stored = await this.store.load(board.id);
        if (!stored.exists) {
          throw boardNotFound();
        }
        return stored.state
          ? this.copyFiles(user, board.id, body.id, stored.state)
          : { state: null, assetIds: [] };
      },
    );
  }

  async list(
    user: UserSummary,
    workspaceId: string,
    query: BoardListQuery,
  ): Promise<BoardListPage> {
    const scope = await this.policy.listScope(user.id, workspaceId, "boards");
    if (!scope) {
      throw workspaceNotFound();
    }
    const createdBy = creatorFilter(scope.createdBy, query.filter, user.id);
    if (createdBy === "none") {
      return { items: [], nextCursor: null };
    }

    const where: Prisma.BoardWhereInput = {
      workspace_id: workspaceId,
      deleted_at: null,
      ...(createdBy ? { created_by: createdBy } : {}),
      ...(query.q
        ? { title: { contains: likeLiteral(query.q), mode: "insensitive" } }
        : {}),
      ...(query.changed === "any"
        ? {}
        : { updated_at: { gte: changedSince(query.changed) } }),
    };
    const rows = await this.prisma.board.findMany({
      where,
      orderBy: [listOrder[query.sort], { id: "asc" }],
      take: BOARD_LIST_PAGE_SIZE + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      select: {
        ...boardSelect,
        created_at: true,
        creator: { select: { id: true, username: true } },
      },
    });

    const page = rows.slice(0, BOARD_LIST_PAGE_SIZE);
    const roles = await this.rolesOn(user, page);
    const items: BoardListItem[] = [];
    for (const [index, row] of page.entries()) {
      const role = roles[index];
      if (!role) continue;
      items.push({
        ...toBoard(row, role),
        createdAt: row.created_at.toISOString(),
        createdBy: toUserSummary(row.creator),
      });
    }
    return { items, nextCursor: nextCursor(rows, page) };
  }

  async rename({ board, role }: BoardAccess, title: string): Promise<Board> {
    const updated = await this.prisma.board
      .update({
        where: { id: board.id, deleted_at: null },
        data: { title },
        select: boardSelect,
      })
      .catch(rethrowMissingBoard);
    this.events.emit(board.id, "board:meta-changed", {
      boardId: board.id,
      title: updated.title,
    });
    return toBoard(updated, role);
  }

  // Удаление мягкое: доска уходит в корзину, документ, версии и файлы остаются.
  async moveToTrash({ user, board }: BoardAccess) {
    await this.prisma.board
      .update({
        where: {
          id: board.id,
          workspace_id: board.workspace_id,
          deleted_at: null,
        },
        data: { deleted_at: new Date(), deleted_by: user.id },
        select: { id: true },
      })
      .catch(rethrowMissingBoard);
    await this.notifier.boardDeleted(board.id);
  }

  // Повтор восстановления отвечает той же доской. Чужие и несуществующие доски не
  // различаем, как в getAccess.
  async restoreFromTrash(user: UserSummary, boardId: string): Promise<Board> {
    const board = await this.requireOwnBoard(
      user,
      boardId,
      "Восстановить доску может только владелец",
    );
    if (board.deleted_at === null) {
      return toBoard(board, "owner");
    }

    const restored = await this.prisma.board
      .update({
        where: { id: board.id },
        data: { deleted_at: null, deleted_by: null },
        select: boardSelect,
      })
      .catch(rethrowMissingBoard);
    return toBoard(restored, "owner");
  }

  async deletePermanently(user: UserSummary, boardId: string): Promise<void> {
    const board = await this.requireOwnBoard(
      user,
      boardId,
      "Удалить доску навсегда может только владелец",
    );
    if (board.deleted_at === null) {
      throw notInTrash();
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.asset.updateMany({
        where: { board_id: board.id, status: "pending" },
        data: { board_id: null },
      });
      await tx.asset.updateMany({
        where: { board_id: board.id },
        data: { board_id: null, status: "deleting", deleted_at: new Date() },
      });
      const { count } = await tx.board.deleteMany({
        where: { id: board.id, deleted_at: { not: null } },
      });
      if (count === 0) {
        throw notInTrash();
      }
    });
  }

  async getWorkspaceBoardTrash(
    workspaceId: string,
    userId: number,
  ): Promise<WorkspaceBoardTrash> {
    if (!(await this.findMembership(workspaceId, userId))) {
      throw new NotFoundException("Workspace не найден");
    }

    const boards = await this.prisma.board.findMany({
      where: { workspace_id: workspaceId, deleted_at: { not: null } },
      orderBy: { deleted_at: "desc" },
      select: { id: true, title: true, deleted_at: true },
    });

    return {
      boards: boards.flatMap(({ id, title, deleted_at }) =>
        deleted_at ? [{ id, title, deletedAt: deleted_at.toISOString() }] : [],
      ),
    };
  }

  async deleteBoard(
    workspaceId: string,
    boardId: string,
    user: UserSummary,
  ): Promise<void> {
    const access = await this.getAccess(user, boardId);
    if (access.board.workspace_id !== workspaceId.toLowerCase()) {
      throw boardNotFound();
    }
    if (access.role !== "owner") {
      throw new ForbiddenException("Нет прав удалять доски");
    }
    await this.moveToTrash(access);
  }

  // Документ читаем, только когда доски с этим id ещё нет: повтор запроса его не грузит.
  private async insertBoard(
    user: UserSummary,
    workspaceId: string,
    body: CreateBoard,
    loadContent?: () => Promise<BoardContent>,
  ): Promise<Board> {
    const canCreate = await this.policy.canCreate(user.id, workspaceId);
    if (canCreate === null) {
      throw workspaceNotFound();
    }
    if (!canCreate) {
      throw new ForbiddenException(
        "Нельзя создавать доски в этом пространстве",
      );
    }

    const existing = await this.findIncludingTrashed(body.id);
    if (existing) {
      return this.resolveRepeatedCreate(user, workspaceId, existing);
    }

    const { state, assetIds } = loadContent
      ? await loadContent()
      : { state: null, assetIds: [] };
    let board: BoardRecord;
    try {
      board = await this.prisma.$transaction(async (tx) => {
        const created = await tx.board.create({
          data: {
            id: body.id,
            workspace_id: workspaceId,
            title: body.title,
            created_by: user.id,
            ...(state ? { snapshot: new Uint8Array(state) } : {}),
          },
          select: boardWithTrashSelect,
        });
        if (assetIds.length > 0) {
          const { count } = await tx.asset.updateMany({
            where: { id: { in: assetIds }, status: "pending" },
            data: { board_id: created.id, status: "ready" },
          });
          if (count !== assetIds.length) {
            throw new Error("Файлы копии удалены до её создания");
          }
        }
        return created;
      });
    } catch (error) {
      if (assetIds.length > 0) {
        await this.assets.abandon(assetIds).catch(() => undefined);
      }
      // Два одинаковых запроса разом: второй упирается в первичный ключ, это тоже повтор.
      const raced =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
          ? await this.findIncludingTrashed(body.id)
          : null;
      if (!raced) {
        throw error;
      }
      return this.resolveRepeatedCreate(user, workspaceId, raced);
    }
    return this.toBoardForUser(user, board);
  }

  private async copyFiles(
    user: UserSummary,
    boardId: string,
    copyId: string,
    state: Uint8Array,
  ): Promise<BoardContent> {
    const document = documentFromSnapshot(state);
    try {
      const files = await this.readableFiles(
        user,
        boardId,
        mediaSources(document),
      );
      const assetIds: string[] = [];
      const replacements = new Map<string, string>();
      for (let start = 0; start < files.length; start += COPY_BATCH) {
        const results = await Promise.allSettled(
          files.slice(start, start + COPY_BATCH).map(async (file) => {
            const id = randomUUID();
            assetIds.push(id);
            const copied = await this.assets.copy(
              {
                id,
                uploaded_by: user.id,
                mime: file.mime,
                size_bytes: file.size_bytes,
                original_name: file.original_name,
                path: `boards/${copyId}/${id}`,
              },
              file.path,
            );
            if (!copied) {
              assetIds.splice(assetIds.indexOf(id), 1);
              return;
            }
            for (const source of file.sources) {
              replacements.set(source, `/api/boards/${copyId}/files/${id}`);
            }
          }),
        );
        const failed = results.find((result) => result.status === "rejected");
        if (failed) {
          await this.assets.abandon(assetIds).catch(() => undefined);
          throw failed.reason;
        }
      }
      if (replacements.size === 0) {
        return { state, assetIds };
      }
      // state не годится для сравнения: в журнале лежит и уже удалённое.
      const sizeBefore = Y.encodeStateAsUpdate(document).byteLength;
      replaceMediaSources(document, replacements, null);
      const copied = Y.encodeStateAsUpdate(document);
      // Замена ссылок увеличивает документ, а в доску больше лимита уже ничего не добавить.
      if (
        copied.byteLength > BOARD_DOCUMENT_MAX_BYTES &&
        copied.byteLength > sizeBefore
      ) {
        await this.assets.abandon(assetIds).catch(() => undefined);
        throw new ConflictException("Копия доски будет слишком большой");
      }
      return { state: copied, assetIds };
    } finally {
      document.destroy();
    }
  }

  private async readableFiles(
    user: UserSummary,
    boardId: string,
    sources: Iterable<string>,
  ) {
    const fileIds = new Set<string>();
    const links = new Map<string, string[]>();
    for (const source of sources) {
      const [, owner, id] = FILE_URL.exec(source.toLowerCase()) ?? [];
      if (!owner || !id) continue;
      fileIds.add(id);
      const key = `${owner}/${id}`;
      const matching = links.get(key);
      if (matching) matching.push(source);
      else links.set(key, [source]);
    }
    if (fileIds.size === 0) return [];

    const assets = await this.prisma.asset.findMany({
      where: {
        id: { in: [...fileIds] },
        status: "ready",
        deleted_at: null,
      },
    });
    const readable = new Map([[boardId, true]]);
    const files: ((typeof assets)[number] & { sources: string[] })[] = [];
    for (const asset of assets) {
      const owner = asset.board_id;
      const matching = links.get(`${owner}/${asset.id}`);
      if (!owner || !matching) continue;
      let allowed = readable.get(owner);
      if (allowed === undefined) {
        allowed = await this.getAccess(user, owner).then(
          () => true,
          (error: unknown) => {
            if (error instanceof NotFoundException) return false;
            throw error;
          },
        );
        readable.set(owner, allowed);
      }
      if (allowed) files.push({ ...asset, sources: matching });
    }
    return files;
  }

  private findIncludingTrashed(id: string) {
    return this.prisma.board.findUnique({
      where: { id },
      select: boardWithTrashSelect,
    });
  }

  // Доска с этим id уже есть. Если её создал этот же запрос раньше, отвечаем ею же.
  private resolveRepeatedCreate(
    user: UserSummary,
    workspaceId: string,
    board: BoardWithTrashRecord,
  ) {
    const same =
      board.created_by === user.id &&
      board.workspace_id === workspaceId.toLowerCase() &&
      board.deleted_at === null;
    if (!same) {
      throw new ConflictException("Доска с таким id уже есть");
    }
    return this.toBoardForUser(user, board);
  }

  private async toBoardForUser(user: UserSummary, board: BoardRecord) {
    const role = await this.policy.getRole(user.id, board);
    if (!role) {
      throw new ForbiddenException("Нет доступа к доске");
    }
    return toBoard(board, role);
  }

  // Роли на досках страницы спрашиваем разом: у модуля участников это запросы в базу.
  private rolesOn(user: UserSummary, boards: BoardRecord[]) {
    return Promise.all(
      boards.map((board) => this.policy.getRole(user.id, board)),
    );
  }

  private async requireOwnBoard(
    user: UserSummary,
    boardId: string,
    forbiddenMessage: string,
  ) {
    const board = await this.findIncludingTrashed(boardId);
    const role = board ? await this.policy.getRole(user.id, board) : null;
    if (!board || !role) {
      throw boardNotFound();
    }
    if (role !== "owner") {
      throw new ForbiddenException(forbiddenMessage);
    }
    return board;
  }

  private findMembership(workspaceId: string, userId: number) {
    return this.prisma.workspaceMember.findUnique({
      where: {
        workspace_id_user_id: { workspace_id: workspaceId, user_id: userId },
      },
      select: { role: true },
    });
  }
}

const listOrder = {
  updated: { updated_at: "desc" },
  created: { created_at: "desc" },
  title: { title: "asc" },
} as const satisfies Record<
  BoardListQuery["sort"],
  Prisma.BoardOrderByWithRelationInput
>;

const changedDays = {
  day: 1,
  week: 7,
  month: 30,
} as const satisfies Record<Exclude<BoardListQuery["changed"], "any">, number>;

function changedSince(changed: keyof typeof changedDays) {
  return new Date(Date.now() - changedDays[changed] * 24 * 60 * 60 * 1000);
}

// Чьи доски выбрать: число — только этого автора, { not } — всех, кроме него, null — всех,
// none — никаких.
function creatorFilter(
  scope: number | null,
  filter: BoardListQuery["filter"],
  userId: number,
): number | null | "none" | { not: number } {
  if (filter === "mine")
    return scope === null || scope === userId ? userId : "none";
  if (filter === "shared") return scope === null ? { not: userId } : "none";
  return scope;
}

// Страницу запрашиваем на одну запись длиннее: так узнаём, есть ли следующая.
function nextCursor(rows: { id: string }[], page: { id: string }[]) {
  return rows.length > page.length ? (page.at(-1)?.id ?? null) : null;
}

function likeLiteral(text: string) {
  return text.replace(/[\\%_]/g, "\\$&");
}

function boardNotFound() {
  return new NotFoundException("Доска не найдена");
}

function rethrowMissingBoard(error: unknown): never {
  throw error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2025"
    ? boardNotFound()
    : error;
}

function workspaceNotFound() {
  return new NotFoundException("Пространство не найдено");
}

function notInTrash() {
  return new ConflictException("Сначала переместите доску в корзину");
}

const COPY_BATCH = 8;
const UUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
// Query и fragment на выбор файла не влияют, поэтому ссылка с ними тоже ведёт на файл.
const FILE_URL = new RegExp(`^/api/boards/(${UUID})/files/(${UUID})(?:[?#]|$)`);

const COPY_SUFFIX = " (копия)";

export function copyTitle(title: string) {
  const max = BOARD_TITLE_MAX_LENGTH - COPY_SUFFIX.length;
  const cut =
    title.length > max
      ? title
          .slice(0, max)
          .replace(/[\uD800-\uDBFF]$/, "")
          .trimEnd()
      : title;
  return `${cut}${COPY_SUFFIX}`;
}

export function toBoard(board: BoardRecord, role: BoardRole): Board {
  return {
    id: board.id,
    workspaceId: board.workspace_id,
    title: board.title,
    role,
    updatedAt: board.updated_at.toISOString(),
  };
}
