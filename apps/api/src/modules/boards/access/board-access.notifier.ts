import { randomUUID } from "node:crypto";

import {
  Inject,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { BoardRole } from "@tabula/contracts/common";

import { PrismaService } from "../../../prisma/prisma.service.js";
import { SessionService } from "../../auth/session.service.js";
import { BoardEventsService } from "../events/board-events.service.js";
import type { ResolveSocketRole } from "../events/board-events.service.js";
import { BoardCluster } from "../sync/board-cluster.js";
import { BoardRoomsService } from "../sync/board-rooms.service.js";
import { BoardAccessPolicy } from "./board-access.policy.js";

@Injectable()
export class BoardAccessNotifier {
  constructor(
    @Inject(BoardEventsService) private readonly events: BoardEventsService,
    @Inject(BoardRoomsService) private readonly rooms: BoardRoomsService,
    @Inject(BoardAccessPolicy) private readonly policy: BoardAccessPolicy,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(BoardCluster) private readonly cluster: BoardCluster,
  ) {
    cluster.onRecheck = async (boardId) => {
      // При потере команд адаптера каждый инстанс проверяет свои сокеты сам.
      // Задержавшееся сообщение не должно отключить новую разрешённую сессию.
      try {
        const { ids, resolve } = await this.resolver("board", boardId);
        await Promise.all([
          this.events.refreshAccess(ids, resolve, undefined, true),
          this.rooms.refreshAccess(ids, resolve, undefined, true),
        ]);
      } catch {
        this.events.pauseLocal(boardId);
        this.rooms.disconnectLocal(boardId);
      }
    };
  }

  async refresh(target: "board" | "workspace", id: string, userId?: number) {
    const resourceId = id.toLowerCase();
    const boardLink = target === "board" && userId === undefined;
    if (!boardLink) return this.refreshChannels(target, resourceId, userId);

    // У каждого пересчёта свой набор подключений. При сбое fetchSockets
    // резервные команды не должны затронуть вошедших во время повтора.
    const snapshot = `board:${resourceId}:check:${randomUUID()}`;
    try {
      this.events.markConnections(resourceId, snapshot);
      this.rooms.markConnections(resourceId, snapshot);
      await this.refreshChannels(target, resourceId, userId, snapshot);
    } finally {
      this.events.clearMark(snapshot);
      this.rooms.clearMark(snapshot);
    }
  }

  private async refreshChannels(
    target: "board" | "workspace",
    resourceId: string,
    userId?: number,
    snapshot?: string,
  ) {
    let checkEvents = true;
    let checkDocument = true;
    // После изменения ссылки повторяем только неудачные проверки с актуальными
    // правами, чтобы сбой /events не отключал работающий сокет документа.
    for (let attempt = 0; attempt < (snapshot ? 2 : 1); attempt++) {
      try {
        const { ids, resolve } = await this.resolver(target, resourceId);
        const [eventsResult, documentResult]: [
          PromiseSettledResult<void>,
          PromiseSettledResult<void>,
        ] = await Promise.allSettled([
          checkEvents
            ? this.events.refreshAccess(ids, resolve, userId)
            : undefined,
          checkDocument
            ? this.rooms.refreshAccess(ids, resolve, userId)
            : undefined,
        ]);
        checkEvents = eventsResult.status === "rejected";
        checkDocument = documentResult.status === "rejected";
        if (!checkEvents && !checkDocument) return;
      } catch (error) {
        if (!snapshot) throw error;
      }
    }
    if (snapshot) {
      if (checkEvents) this.events.pauseDelivery(resourceId, snapshot);
      if (checkDocument) this.rooms.disconnectUnverified(snapshot);
      this.cluster.publishControl(resourceId);
    }
    throw new ServiceUnavailableException("Не удалось обновить подключения");
  }

  private async resolver(target: "board" | "workspace", id: string) {
    const boards = await this.prisma.board.findMany({
      where: {
        ...(target === "board" ? { id } : { workspace_id: id }),
        deleted_at: null,
      },
      select: { id: true, workspace_id: true, created_by: true },
    });
    const byId = new Map(boards.map((b) => [b.id, b]));
    const ids = target === "board" ? [id] : [...byId.keys()];
    const check: ResolveSocketRole = async (data, boardId) => {
      const board = byId.get(boardId);
      if (!board || !(await this.sessions.activeUntil(BigInt(data.sessionId))))
        return null;
      return (await this.policy.resolve(data.user.id, board, data.sessionId))
        .role;
    };
    // Сокет документа и подписка /events одной сессии получают одно решение.
    const roles = new Map<string, Promise<BoardRole | null>>();
    const resolve: ResolveSocketRole = (data, boardId) => {
      const key = `${data.sessionId}:${boardId}`;
      const role = roles.get(key) ?? check(data, boardId);
      roles.set(key, role);
      return role;
    };
    return { ids, resolve };
  }

  async accessChanged(boardId: string, userId: number, role: BoardRole | null) {
    await this.events.notifyAccessChanged(boardId, userId, role);
    if (role === null) {
      await this.rooms.disconnectUser(boardId, userId);
    }
  }

  async boardDeleted(boardId: string) {
    this.events.notifyBoardDeleted(boardId);
    await this.rooms.disconnectAll(boardId, "Доску удалили");
  }
}
