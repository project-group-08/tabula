import { Injectable, Logger } from "@nestjs/common";
import type { BoardRole } from "@tabula/contracts/common";
import type {
  BoardEventsClientToServerEvents,
  BoardEventsServerToClientEvents,
} from "@tabula/contracts/ws";
import type { Namespace } from "socket.io";

import type { SocketUserData } from "../../auth/socket-auth.js";

export type EventsNamespace = Namespace<
  BoardEventsClientToServerEvents,
  BoardEventsServerToClientEvents,
  Record<string, never>,
  SocketUserData
>;
type EventName = keyof BoardEventsServerToClientEvents;

export const boardEventsChannel = (boardId: string) => `board:${boardId}`;
export const boardEventsPendingRoom = (boardId: string) =>
  `board:${boardId}:pending`;

@Injectable()
export class BoardEventsService {
  private readonly logger = new Logger(BoardEventsService.name);
  private namespace: EventsNamespace | undefined;

  attach(namespace: EventsNamespace) {
    this.namespace = namespace;
  }

  emit<E extends EventName>(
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
    this.namespace?.in(snapshot).socketsJoin(boardEventsPendingRoom(boardId));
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
