import {
  HttpException,
  Inject,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import {
  type OnGatewayConnection,
  type OnGatewayInit,
  WebSocketGateway,
} from "@nestjs/websockets";
import {
  BOARD_EVENTS_NAMESPACE,
  type BoardEventsClientToServerEvents,
  type BoardEventsServerToClientEvents,
  type BoardSubscriptionReply,
  BoardSubscriptionSchema,
} from "@tabula/contracts/ws";
import type { Socket } from "socket.io";

import { RateLimiter } from "../../../common/rate-limiter.js";
import {
  SocketAuthenticator,
  type SocketUserData,
} from "../../auth/socket-auth.js";
import { BoardsService } from "../boards.service.js";
import {
  BoardEventsService,
  type EventsNamespace,
  boardEventsChannel,
  boardEventsPendingRoom,
} from "./board-events.service.js";

type EventsSocket = Socket<
  BoardEventsClientToServerEvents,
  BoardEventsServerToClientEvents,
  Record<string, never>,
  SocketUserData
>;

const SUBSCRIBES_PER_SECOND = 5;
const SUBSCRIBES_BURST = 20;

type PendingSubscribes = {
  count: number;
  cancelled: boolean;
  queue: Promise<unknown>;
};

@WebSocketGateway({
  namespace: BOARD_EVENTS_NAMESPACE,
  serveClient: false,
})
export class BoardEventsGateway implements OnGatewayInit, OnGatewayConnection {
  private readonly logger = new Logger(BoardEventsGateway.name);

  constructor(
    @Inject(SocketAuthenticator) private readonly auth: SocketAuthenticator,
    @Inject(BoardsService) private readonly boards: BoardsService,
    @Inject(BoardEventsService) private readonly events: BoardEventsService,
  ) {}

  afterInit(namespace: EventsNamespace) {
    this.events.attach(namespace);
    namespace.use(this.auth.middleware());
  }

  handleConnection(socket: EventsSocket) {
    this.auth.watch(socket, () => undefined);
    // Если межсерверное уведомление потерялось, пассивная подписка тоже
    // должна закончиться. В отличие от документа у неё нет входящих правок.
    const timer = setInterval(() => {
      for (const room of socket.rooms) {
        const match = /^board:([0-9a-f-]{36})$/.exec(room);
        const boardId = match?.[1];
        if (!boardId || socket.rooms.has(boardEventsPendingRoom(boardId)))
          continue;
        void this.boards.getSocketAccess(socket.data, boardId).catch(() => {
          if (!socket.rooms.has(room)) return;
          socket.emit("access:changed", { boardId, role: null });
          void socket.leave(room);
        });
      }
    }, 30000);
    timer.unref();
    socket.once("disconnect", () => clearInterval(timer));
    const limiter = new RateLimiter(SUBSCRIBES_PER_SECOND, SUBSCRIBES_BURST);
    const pending = new Map<string, PendingSubscribes>();
    socket.on("board:subscribe", (raw, reply) => {
      if (!limiter.take()) {
        if (typeof reply === "function") {
          reply({ ok: false, error: "Слишком много запросов" });
        }
        return;
      }
      void this.subscribe(socket, raw, reply, pending);
    });
    socket.on("board:unsubscribe", (raw) => {
      const message = BoardSubscriptionSchema.safeParse(raw);
      if (message.success) {
        const boardId = message.data.boardId.toLowerCase();
        const subscribes = pending.get(boardId);
        if (subscribes) {
          subscribes.cancelled = true;
          pending.delete(boardId);
        }
        void socket.leave(boardEventsChannel(boardId));
        void socket.leave(boardEventsPendingRoom(boardId));
      }
    });
  }

  private async subscribe(
    socket: EventsSocket,
    raw: unknown,
    reply: (reply: BoardSubscriptionReply) => void,
    pending: Map<string, PendingSubscribes>,
  ) {
    if (typeof reply !== "function") {
      return;
    }

    const message = BoardSubscriptionSchema.safeParse(raw);
    if (!message.success) {
      reply({ ok: false, error: "Неверный запрос подписки" });
      return;
    }

    const boardId = message.data.boardId.toLowerCase();
    const subscribes = pending.get(boardId) ?? {
      count: 0,
      cancelled: false,
      queue: Promise.resolve(),
    };
    pending.set(boardId, subscribes);
    subscribes.count += 1;
    const result = subscribes.queue.then(() =>
      this.joinChannel(socket, boardId, subscribes),
    );
    subscribes.queue = result;
    try {
      reply(await result);
    } finally {
      subscribes.count -= 1;
      if (subscribes.count === 0 && pending.get(boardId) === subscribes) {
        pending.delete(boardId);
      }
    }
  }

  private async joinChannel(
    socket: EventsSocket,
    boardId: string,
    subscribes: PendingSubscribes,
  ): Promise<BoardSubscriptionReply> {
    const channel = boardEventsChannel(boardId);
    const pendingRoom = boardEventsPendingRoom(boardId);
    try {
      await this.boards.getSocketAccess(socket.data, boardId);
      if (subscribes.cancelled) {
        return { ok: false, error: "Подписку отменили" };
      }
      const joined = socket.rooms.has(channel);
      await socket.join(joined ? channel : [channel, pendingRoom]);
      const { role } = await this.boards
        .getSocketAccess(socket.data, boardId)
        .catch(async (error: unknown) => {
          if (
            !subscribes.cancelled &&
            (!joined || error instanceof HttpException)
          ) {
            await socket.leave(channel);
            await socket.leave(pendingRoom);
          }
          throw error;
        });
      if (subscribes.cancelled) {
        return { ok: false, error: "Подписку отменили" };
      }
      await socket.leave(pendingRoom);
      return { ok: true, role };
    } catch (error) {
      if (!(error instanceof HttpException)) {
        this.logger.error(
          `Сбой подписки на события доски ${boardId}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
      return {
        ok: false,
        error:
          error instanceof NotFoundException
            ? "Доска не найдена"
            : "Не удалось подписаться",
      };
    }
  }
}
