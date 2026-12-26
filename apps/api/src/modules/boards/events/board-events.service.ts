import { Inject, Injectable, Logger } from "@nestjs/common";
import type { BoardRole } from "@tabula/contracts/common";
import type {
  BoardEventsClientToServerEvents,
  BoardEventsServerToClientEvents,
  BoardVersionRestored,
} from "@tabula/contracts/ws";
import type { Namespace } from "socket.io";

import type { SocketUserData } from "../../auth/socket-auth.js";
import { BoardCluster } from "../sync/board-cluster.js";

export type EventsBetweenServers = {
  "board:version-restored": (message: BoardVersionRestored) => void;
};

export type EventsNamespace = Namespace<
  BoardEventsClientToServerEvents,
  BoardEventsServerToClientEvents,
  EventsBetweenServers,
  SocketUserData
>;
type EventName = keyof BoardEventsServerToClientEvents;

export const boardEventsChannel = (boardId: string) => `board:${boardId}`;
export const boardEventsPendingRoom = (boardId: string) =>
  `board:${boardId}:pending`;
export const invalidatedCheck = (boardId: string) =>
  `board:${boardId}:invalidated`;
export const invalidatedJoin = (boardId: string) =>
  `board:${boardId}:invalidated-join`;

@Injectable()
export class BoardEventsService {
  private readonly logger = new Logger(BoardEventsService.name);
  private namespace: EventsNamespace | undefined;
  private readonly missed = new WeakMap<
    object,
    Map<string, BoardVersionRestored>
  >();

  constructor(@Inject(BoardCluster) private readonly cluster: BoardCluster) {}

  attach(namespace: EventsNamespace) {
    this.namespace = namespace;
    namespace.on("board:version-restored", (message) =>
      this.restoreLocally(message),
    );
  }

  // Каждый сервер сам различает активные и приостановленные подписки в момент доставки.
  // Для закрытия истории достаточно последнего восстановления за время паузы.
  private restoreLocally(message: BoardVersionRestored) {
    const namespace = this.namespace;
    if (!namespace) return;
    const channel = boardEventsChannel(message.boardId);
    const waiting = boardEventsPendingRoom(message.boardId);
    namespace.local
      .to(channel)
      .except(waiting)
      .emit("board:version-restored", message);
    for (const id of namespace.adapter.rooms.get(waiting) ?? []) {
      const socket = namespace.sockets.get(id);
      if (!socket?.rooms.has(channel)) continue;
      const messages =
        this.missed.get(socket) ?? new Map<string, BoardVersionRestored>();
      messages.set(message.boardId, message);
      this.missed.set(socket, messages);
    }
  }

  takeRestore(socket: object, boardId: string) {
    const messages = this.missed.get(socket);
    const message = messages?.get(boardId);
    messages?.delete(boardId);
    return message;
  }

  versionRestored(message: BoardVersionRestored) {
    this.restoreLocally(message);
    if (this.cluster.enabled)
      this.namespace?.serverSideEmit("board:version-restored", message);
  }

  emit<E extends Exclude<EventName, "board:version-restored">>(
    boardId: string,
    event: E,
    ...payload: Parameters<BoardEventsServerToClientEvents[E]>
  ) {
    this.namespace
      ?.to(boardEventsChannel(boardId))
      .except(boardEventsPendingRoom(boardId))
      .emit(event, ...payload);
  }

  async notifyAccessChanged(
    boardId: string,
    userId: number,
    role: BoardRole | null,
  ) {
    const namespace = this.namespace;
    if (!namespace) {
      return;
    }
    const channel = boardEventsChannel(boardId);
    const sockets = await namespace
      .in(channel)
      .fetchSockets()
      .catch((error: unknown) => {
        this.logger.warn(
          `Не удалось получить подписчиков доски ${boardId} со всех серверов: ${String(error)}`,
        );
        return namespace.local.in(channel).fetchSockets();
      });
    for (const socket of sockets) {
      if (socket.data.user.id === userId) {
        socket.emit("access:changed", { boardId, role });
        if (role === null) {
          socket.leave(channel);
          socket.leave(boardEventsPendingRoom(boardId));
        }
      }
    }
  }

  async refreshAccess(
    boardIds: string[],
    resolve: ResolveSocketRole,
    userId?: number,
  ) {
    if (!this.namespace || !boardIds.length) return;
    const sockets = await this.namespace
      .in(boardIds.map(boardEventsChannel))
      .fetchSockets();
    for (const socket of sockets) {
      if (userId !== undefined && socket.data.user.id !== userId) continue;
      for (const boardId of boardIds) {
        const channel = boardEventsChannel(boardId);
        if (!socket.rooms.has(channel)) continue;
        const role = await resolve(socket.data, boardId);
        socket.emit("access:changed", { boardId, role });
        if (!role) {
          socket.leave(channel);
          socket.leave(boardEventsPendingRoom(boardId));
        }
      }
    }
  }

  markConnections(boardId: string, snapshot: string) {
    this.namespace?.in(boardEventsChannel(boardId)).socketsJoin(snapshot);
  }

  clearMark(snapshot: string) {
    this.namespace?.in(snapshot).socketsLeave(snapshot);
  }

  pauseDelivery(boardId: string, snapshot: string) {
    // Повторный join уже занятой pending-комнаты не виден старой проверке.
    // У подписки и фоновой проверки независимые метки: они могут идти параллельно.
    this.namespace
      ?.in(snapshot)
      .socketsJoin([
        boardEventsPendingRoom(boardId),
        invalidatedCheck(boardId),
        invalidatedJoin(boardId),
      ]);
  }

  notifyBoardDeleted(boardId: string) {
    const channel = boardEventsChannel(boardId);
    this.namespace?.to(channel).emit("access:changed", { boardId, role: null });
    this.namespace
      ?.in(channel)
      .socketsLeave([channel, boardEventsPendingRoom(boardId)]);
  }
}

export type ResolveSocketRole = (
  data: SocketUserData,
  boardId: string,
) => Promise<BoardRole | null>;
