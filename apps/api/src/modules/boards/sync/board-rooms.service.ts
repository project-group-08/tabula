import {
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  countElements,
  exceedsDocumentSize,
  exceedsElementLimit,
  hasUnknownItems,
  restoreDocument,
} from "@tabula/board-doc";
import {
  BOARD_DOCUMENT_MAX_BYTES,
  BOARD_ELEMENTS_MAX,
  canEditBoard,
  type BoardRole,
  type UserSummary,
} from "@tabula/contracts/common";
import {
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from "y-protocols/awareness";
import * as Y from "yjs";

import type { Prisma } from "../../../generated/prisma/client.js";
import {
  BoardEventsService,
  type ResolveSocketRole,
} from "../events/board-events.service.js";
import { BoardCluster } from "./board-cluster.js";
import { BoardDocumentStore } from "./board-document.store.js";
import { BoardRoom } from "./board-room.js";
import {
  BoardSyncError,
  DocumentLimitError,
  ElementLimitError,
  ReadOnlyBoardError,
} from "./sync-errors.js";
import {
  boardChannel,
  type BoardServer,
  type BoardServerSideEvents,
  type BoardSocket,
} from "./sync-socket.js";

const COMPACT_AFTER = 200;
const VERSION_INTERVAL_MS = 10 * 60 * 1000;
const OPEN_ATTEMPTS = 3;

type RestoreOrigin = { restoredBy: number };

const REMOTE = Symbol("remote");
const CAUGHT_UP = Symbol("caught-up");

type AwarenessChanges = {
  added: number[];
  updated: number[];
  removed: number[];
};

export type BoardState = {
  update: Uint8Array;
  awareness: Uint8Array;
};

@Injectable()
export class BoardRoomsService {
  private readonly logger = new Logger(BoardRoomsService.name);
  private readonly rooms = new Map<string, BoardRoom>();
  private readonly loading = new Map<string, Promise<BoardRoom>>();
  private server: BoardServer | undefined;

  constructor(
    @Inject(BoardDocumentStore) private readonly store: BoardDocumentStore,
    @Inject(BoardEventsService) private readonly events: BoardEventsService,
    @Inject(BoardCluster) private readonly cluster: BoardCluster,
  ) {}

  attach(server: BoardServer) {
    this.server = server;
    server.on("board:update", (boardId, update) => {
      const room = this.rooms.get(boardId);
      if (room && !room.closed) {
        Y.applyUpdate(room.document, update, REMOTE);
      }
    });
    server.on("board:awareness", (boardId, update) => {
      const room = this.rooms.get(boardId);
      if (room && !room.closed) {
        applyAwarenessUpdate(room.awareness, update, REMOTE);
      }
    });
    server.on("board:edits", (boardId, editors, recipient) => {
      const room = this.rooms.get(boardId);
      if (
        room &&
        !room.closed &&
        (recipient === null || server.sockets.sockets.has(recipient))
      ) {
        room.returnEdits(editors);
      }
    });
  }

  open(boardId: string): Promise<BoardRoom> {
    const room = this.rooms.get(boardId);
    if (room) {
      return Promise.resolve(room);
    }

    let pending = this.loading.get(boardId);
    if (!pending) {
      pending = this.load(boardId).finally(() => this.loading.delete(boardId));
      this.loading.set(boardId, pending);
    }
    return pending;
  }

  async enter(boardId: string, socketId: string, clientId: number) {
    for (let attempt = 0; attempt < OPEN_ATTEMPTS; attempt += 1) {
      const room = await this.open(boardId);
      if (room.closed) {
        continue;
      }
      if (!room.admit(socketId, clientId)) {
        throw new BoardSyncError("Этот клиент документа уже подключён");
      }
      return room;
    }
    throw new BoardSyncError("Доска недоступна");
  }

  applyClientUpdate(
    room: BoardRoom,
    update: Uint8Array,
    role: BoardRole,
    origin: BoardSocket,
  ) {
    if (room.closed) {
      return;
    }
    if (!canEditBoard(role)) {
      if (hasUnknownItems(room.document, update)) {
        throw new ReadOnlyBoardError();
      }
      return;
    }

    if (exceedsElementLimit(room.document, update, BOARD_ELEMENTS_MAX)) {
      throw new ElementLimitError();
    }
    if (this.exceedsDocumentLimit(room, update)) {
      throw new DocumentLimitError();
    }

    Y.applyUpdate(room.document, update, origin);
  }

  // TODO(решение): как держать лимит размера документа на нескольких инстансах? Каждый проверяет свою копию, правки с других инстансов не проверяются (ADR-0022).
  private exceedsDocumentLimit(room: BoardRoom, update: Uint8Array) {
    const { pendingStructs, pendingDs } = room.document.store;
    if (
      pendingStructs === null &&
      pendingDs === null &&
      room.documentBytes + update.byteLength <= BOARD_DOCUMENT_MAX_BYTES
    ) {
      return false;
    }
    room.documentBytes = Y.encodeStateAsUpdate(room.document).byteLength;
    if (room.documentBytes + update.byteLength <= BOARD_DOCUMENT_MAX_BYTES) {
      return false;
    }
    return exceedsDocumentSize(room.document, update, BOARD_DOCUMENT_MAX_BYTES);
  }

  private restoreExceedsLimit(room: BoardRoom, snapshot: Uint8Array) {
    const before = Y.encodeStateAsUpdate(room.document);
    const copy = new Y.Doc();
    try {
      Y.applyUpdate(copy, before);
      copy.clientID = room.document.clientID;
      restoreDocument(copy, snapshot, null);
      const after = Y.encodeStateAsUpdate(copy).byteLength;
      return after > BOARD_DOCUMENT_MAX_BYTES && after > before.byteLength;
    } finally {
      copy.destroy();
    }
  }

  applyClientAwareness(
    room: BoardRoom,
    update: Uint8Array,
    origin: BoardSocket,
  ) {
    if (!room.closed) {
      applyAwarenessUpdate(room.awareness, update, origin);
    }
  }

  async syncClient(
    room: BoardRoom,
    update: Uint8Array,
    checkAccess: () => Promise<BoardRole>,
    origin: BoardSocket,
  ): Promise<BoardState> {
    await this.catchUpFromDatabase(room);
    // Пока читали журнал, ссылка могла измениться. До проверки сокет остаётся в pending.
    const role = await checkAccess();
    if (!origin.connected || room.closed)
      throw new BoardSyncError("Доска недоступна");
    this.applyClientUpdate(room, update, role, origin);
    await origin.leave(room.pendingRoom);
    let state: Uint8Array | undefined;
    await room.enqueue(async () => {
      state = Y.encodeStateAsUpdate(room.document);
      await this.flushUnsaved(room);
    });
    if (room.closed || !state) {
      throw new BoardSyncError("Доска недоступна");
    }
    return {
      update: state,
      awareness: encodeAwarenessUpdate(room.awareness, [
        ...room.awareness.getStates().keys(),
      ]),
    };
  }

  leave(room: BoardRoom, socket: BoardSocket, clientId: number | undefined) {
    if (room.release(socket.id, clientId) && clientId !== undefined) {
      removeAwarenessStates(room.awareness, [clientId], "server");
    }
    this.releaseIfEmpty(room);
  }

  async restoreVersion(
    boardId: string,
    versionId: string,
    restoredBy: UserSummary,
    withAccess: <T>(
      write: (tx: Prisma.TransactionClient) => Promise<T>,
    ) => Promise<T>,
  ) {
    const version = await this.store.loadVersion(boardId, versionId);
    if (!version) {
      throw new NotFoundException("Версия не найдена");
    }

    for (let attempt = 0; attempt < OPEN_ATTEMPTS; attempt += 1) {
      const room = await this.open(boardId);
      if (room.closed) {
        continue;
      }
      let tooLarge = false;
      let applied = false;
      let committed = false;
      let denied: HttpException | undefined;
      await room.enqueue(async () => {
        tooLarge = this.restoreExceedsLimit(room, version.snapshot);
        if (tooLarge) {
          return;
        }
        await this.catchUpFromDatabase(room);
        await this.writeUnsaved(room);
        const editors = room.takeEdits();
        try {
          const publish = await withAccess(async (tx) => {
            if (room.closed) return;
            // Снимок и восстановление должны фиксироваться или откатываться вместе.
            await this.store.saveVersion(
              boardId,
              Y.encodeStateAsUpdate(room.document),
              editors,
              undefined,
              tx,
            );
            tooLarge = this.restoreExceedsLimit(room, version.snapshot);
            if (tooLarge)
              throw new ConflictException(
                "После восстановления доска будет слишком большой",
              );
            const origin: RestoreOrigin = { restoredBy: restoredBy.id };
            applied = true;
            restoreDocument(room.document, version.snapshot, origin);
            return this.persistBatch(room, tx);
          });
          // Остальные участники видят восстановление только после COMMIT.
          if (applied) {
            committed = true;
            room.lastVersionAt = Date.now();
            this.events.emit(boardId, "board:version-created", { boardId });
          }
          publish?.();
          if (applied) await this.compactIfNeeded(room);
        } catch (error) {
          // Отказ одному редактору не должен закрыть комнату для всех.
          if (applied || !(error instanceof HttpException)) throw error;
          denied = error;
        } finally {
          if (!applied) room.returnEdits(editors);
        }
      });

      if (denied) {
        this.releaseIfEmpty(room);
        throw denied;
      }
      if (room.closed && !committed) {
        if (applied) {
          break;
        }
        continue;
      }
      if (tooLarge) {
        this.releaseIfEmpty(room);
        throw new ConflictException(
          "После восстановления доска будет слишком большой",
        );
      }

      this.events.versionRestored({
        boardId,
        versionId,
        versionCreatedAt: version.createdAt.toISOString(),
        restoredBy,
      });
      this.releaseIfEmpty(room);
      return;
    }
    throw new ServiceUnavailableException("Доска недоступна");
  }

  disconnectUser(boardId: string, userId: number) {
    return this.disconnect(
      boardId,
      "Доступ к доске закрыт",
      (socket) => socket.data.user.id === userId,
    );
  }

  async refreshAccess(
    boardIds: string[],
    resolve: ResolveSocketRole,
    userId?: number,
    local = false,
  ) {
    if (!this.server || !boardIds.length) return;
    const sockets = await (local ? this.server.local : this.server)
      .in(boardIds.map(boardChannel))
      .fetchSockets();
    for (const socket of sockets) {
      if (userId !== undefined && socket.data.user.id !== userId) continue;
      const id = boardIds.find((boardId) =>
        socket.rooms.has(boardChannel(boardId)),
      );
      if (id && !(await resolve(socket.data, id))) {
        socket.emit(
          "apeiro:error",
          local
            ? "Не удалось проверить доступ к доске"
            : "Доступ к доске закрыт",
        );
        socket.disconnect(false);
      }
    }
  }

  markConnections(boardId: string, snapshot: string) {
    this.server?.in(boardChannel(boardId)).socketsJoin(snapshot);
  }

  clearMark(snapshot: string) {
    this.server?.in(snapshot).socketsLeave(snapshot);
  }

  disconnectUnverified(snapshot: string) {
    const sockets = this.server?.in(snapshot);
    sockets?.emit("apeiro:error", "Не удалось проверить доступ к доске");
    sockets?.disconnectSockets(false);
  }

  disconnectLocal(boardId: string) {
    const sockets = this.server?.local.in(boardChannel(boardId));
    sockets?.emit("apeiro:error", "Не удалось проверить доступ к доске");
    sockets?.disconnectSockets(false);
  }

  disconnectAll(boardId: string, reason: string) {
    return this.disconnect(boardId, reason, () => true);
  }

  private async disconnect(
    boardId: string,
    reason: string,
    match: (socket: { data: BoardSocket["data"] }) => boolean,
  ) {
    const server = this.server;
    if (!server) {
      return;
    }
    const channel = boardChannel(boardId);
    const sockets = await server
      .in(channel)
      .fetchSockets()
      .catch((error: unknown) => {
        this.logger.warn(
          `Не удалось получить сокеты доски ${boardId} со всех серверов: ${String(error)}`,
        );
        return server.local.in(channel).fetchSockets();
      });
    for (const socket of sockets) {
      if (match(socket)) {
        socket.emit("apeiro:error", reason);
        socket.disconnect(true);
      }
    }
  }

  private async load(boardId: string) {
    const stored = await this.store.load(boardId);
    const room: BoardRoom = new BoardRoom(boardId, stored, (error) =>
      this.fail(room, error),
    );

    room.document.on("update", (update: Uint8Array, origin: unknown) => {
      room.documentBytes += update.byteLength;
      if (origin === CAUGHT_UP) {
        this.server?.local
          .to(room.channel)
          .except(room.pendingRoom)
          .emit("apeiro:update", update);
      } else if (origin !== REMOTE) {
        this.persistLocalUpdate(room, update, origin);
      }
    });
    room.awareness.on("update", (changes: AwarenessChanges, origin: unknown) =>
      this.broadcastAwareness(room, changes, origin),
    );

    this.rooms.set(boardId, room);
    return room;
  }

  private persistLocalUpdate(
    room: BoardRoom,
    update: Uint8Array,
    origin: unknown,
  ) {
    room.unsaved.push({ update, origin });
    if (room.unsaved.length === 1) {
      void room.enqueue(() => this.flushUnsaved(room));
    }
  }

  private async flushUnsaved(room: BoardRoom) {
    const written = await this.writeUnsaved(room);
    if (!written) {
      return;
    }
    if (
      !written.restored &&
      Date.now() - room.lastVersionAt >= VERSION_INTERVAL_MS
    ) {
      await this.saveVersion(room, new Date(Date.now() - VERSION_INTERVAL_MS));
    }
    await this.compactIfNeeded(room);
  }

  private async compactIfNeeded(room: BoardRoom) {
    if (room.journalLength >= COMPACT_AFTER) {
      await this.store.compactJournal(room.boardId);
      room.journalLength = 0;
    }
  }

  private async writeUnsaved(room: BoardRoom) {
    const publish = await this.persistBatch(room);
    return publish?.();
  }

  private async persistBatch(room: BoardRoom, tx?: Prisma.TransactionClient) {
    const batch = room.unsaved.splice(0);
    if (batch.length === 0) {
      return undefined;
    }
    const merged =
      batch.length === 1
        ? batch[0]!.update
        : Y.mergeUpdates(batch.map(({ update }) => update));
    await this.store.appendUpdate(room.boardId, merged, tx);
    return () => {
      room.journalLength += 1;

      for (const { update, origin } of batch) {
        const author = authorOf(origin);
        if (author !== undefined) {
          room.recordEdit(author);
        }
        this.toChannelExceptSender(room, origin).emit("apeiro:update", update);
      }
      this.forwardToInstances("board:update", room.boardId, merged);
      return { restored: batch.some(({ origin }) => isRestore(origin)) };
    };
  }

  private broadcastAwareness(
    room: BoardRoom,
    changes: AwarenessChanges,
    origin: unknown,
  ) {
    if (origin === REMOTE) {
      return;
    }
    let clients = [...changes.added, ...changes.updated, ...changes.removed];

    if (origin === "timeout") {
      clients = clients.filter((client) => room.hasClient(client));
    }
    if (clients.length === 0) {
      return;
    }
    const update = encodeAwarenessUpdate(room.awareness, clients);
    this.toChannelExceptSender(room, origin).emit("apeiro:awareness", update);
    this.forwardToInstances("board:awareness", room.boardId, update);
  }

  private async saveVersion(room: BoardRoom, notAfter?: Date) {
    await this.catchUpFromDatabase(room);
    const snapshot = Y.encodeStateAsUpdate(room.document);
    await this.writeUnsaved(room);
    const editors = room.takeEdits();
    let saved = false;
    try {
      saved = await this.store.saveVersion(
        room.boardId,
        snapshot,
        editors,
        notAfter,
      );
    } finally {
      if (!saved) {
        room.returnEdits(editors);
      }
    }

    room.lastVersionAt = Date.now();
    if (saved) {
      this.events.emit(room.boardId, "board:version-created", {
        boardId: room.boardId,
      });
    }
  }

  private async differsFromLastVersion(room: BoardRoom) {
    await this.catchUpFromDatabase(room);
    const [last] = await this.store.listVersions(room.boardId, undefined, 1);
    const version = last
      ? await this.store.loadVersion(room.boardId, last.id)
      : null;
    if (!version) {
      return countElements(room.document) > 0;
    }
    const previous = new Y.Doc();
    try {
      Y.applyUpdate(previous, version.snapshot);
      return hasUnknownItems(previous, Y.encodeStateAsUpdate(room.document));
    } finally {
      previous.destroy();
    }
  }

  private async catchUpFromDatabase(room: BoardRoom) {
    if (!this.cluster.enabled || room.closed) {
      return;
    }
    const stored = await this.store.load(room.boardId);
    if (stored.state && !room.closed) {
      Y.applyUpdate(room.document, stored.state, CAUGHT_UP);
    }
  }

  private releaseIfEmpty(room: BoardRoom) {
    if (!room.empty) {
      return;
    }
    void room.enqueue(async () => {
      const sockets = await this.socketsOnAllInstances(room);
      const lastOnBoard = sockets?.length === 0;
      if (
        lastOnBoard &&
        (room.hasEditsSinceVersion || (await this.differsFromLastVersion(room)))
      ) {
        await this.saveVersion(room);
      }
      await this.store.compactJournal(room.boardId);
      room.journalLength = 0;
      if (room.empty && room.unsaved.length === 0) {
        if (!lastOnBoard && room.hasEditsSinceVersion) {
          this.server?.serverSideEmit(
            "board:edits",
            room.boardId,
            room.takeEdits(),
            sockets?.[0]?.id ?? null,
          );
        }
        this.close(room);
      }
    });
  }

  private async socketsOnAllInstances(room: BoardRoom) {
    if (!this.cluster.enabled || !this.server) {
      return [];
    }
    try {
      return await this.server.in(room.channel).fetchSockets();
    } catch {
      return undefined;
    }
  }

  private toChannelExceptSender(room: BoardRoom, origin: unknown) {
    if (!this.server) {
      throw new Error("BoardRoomsService не подключён к серверу Socket.IO");
    }
    const sender = isSocket(origin)
      ? this.server.sockets.sockets.get(origin.id)
      : undefined;
    return (
      sender ? sender.to(room.channel) : this.server.to(room.channel)
    ).except(room.pendingRoom);
  }

  private forwardToInstances(
    event: keyof BoardServerSideEvents,
    boardId: string,
    update: Uint8Array,
  ) {
    if (this.cluster.enabled && this.server) {
      this.server.serverSideEmit(event, boardId, update);
    }
  }

  private fail(room: BoardRoom, error: unknown) {
    this.logger.error(
      `Не удалось сохранить доску ${room.boardId}`,
      error instanceof Error ? error.stack : String(error),
    );
    this.server?.to(room.channel).emit("apeiro:error", "Доска недоступна");
    this.close(room);
  }

  private close(room: BoardRoom) {
    if (this.rooms.get(room.boardId) === room) {
      this.rooms.delete(room.boardId);
    }
    room.destroy();
  }
}

function isRestore(origin: unknown): origin is RestoreOrigin {
  return (
    typeof origin === "object" && origin !== null && "restoredBy" in origin
  );
}

function isSocket(origin: unknown): origin is BoardSocket {
  return (
    typeof origin === "object" &&
    origin !== null &&
    "id" in origin &&
    "data" in origin
  );
}

function authorOf(origin: unknown) {
  if (isRestore(origin)) {
    return origin.restoredBy;
  }
  return isSocket(origin) ? origin.data.user.id : undefined;
}
