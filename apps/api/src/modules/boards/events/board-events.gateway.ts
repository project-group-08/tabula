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
import type { BoardRole } from "@tabula/contracts/common";
import {
  AccessChangedSchema,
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
  invalidatedCheck,
  invalidatedJoin,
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

type Subscription = { role: BoardRole; checking: boolean };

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
    this.events.attach(namespace, async (data, boardId) =>
      Boolean((await this.boards.getSocketAccess(data, boardId)).permanentRole),
    );
    namespace.use(this.auth.middleware());
  }

  handleConnection(socket: EventsSocket) {
    this.auth.watch(socket, () => undefined);
    const pending = new Map<string, PendingSubscribes>();
    const subscriptions = new Map<string, Subscription>();
    // Уведомление мог отправить и другой инстанс через адаптер Socket.IO.
    socket.onAnyOutgoing((event: string, payload: unknown) => {
      if (event !== "access:changed") return;
      const { boardId, role } = AccessChangedSchema.parse(payload);
      if (!role) {
        subscriptions.delete(boardId);
        this.events.takeRestore(socket, boardId);
      } else if (subscriptions.has(boardId))
        subscriptions.set(boardId, { role, checking: false });
    });
    // Если межсерверное уведомление потерялось, пассивная подписка тоже
    // должна закончиться. В отличие от документа у неё нет входящих правок.
    let reconnect = false;
    const timer = setInterval(() => {
      for (const [boardId, subscription] of subscriptions) {
        if (!socket.rooms.has(boardEventsChannel(boardId))) {
          subscriptions.delete(boardId);
          continue;
        }
        if (subscription.checking || pending.has(boardId)) continue;
        subscription.checking = true;
        const current = () =>
          subscriptions.get(boardId) === subscription &&
          socket.rooms.has(boardEventsChannel(boardId));
        void this.recheck(socket, boardId, subscription, current)
          .then((resumed) => {
            if (resumed) reconnect = true;
            // Сокет общий на вкладку. Даём остальным доскам доставить
            // пропущенные восстановления до повторного входа в /events.
            if (
              reconnect &&
              ![...subscriptions.keys()].some((id) =>
                socket.rooms.has(boardEventsPendingRoom(id)),
              )
            ) {
              socket.disconnect(false);
            }
          })
          .catch(() => socket.disconnect(false))
          .finally(() => {
            subscription.checking = false;
          });
      }
    }, 30000);
    timer.unref();
    socket.once("disconnect", () => clearInterval(timer));
    const limiter = new RateLimiter(SUBSCRIBES_PER_SECOND, SUBSCRIBES_BURST);
    socket.on("board:subscribe", (raw, reply) => {
      if (!limiter.take()) {
        if (typeof reply === "function") {
          reply({ ok: false, error: "Слишком много запросов" });
        }
        return;
      }
      void this.subscribe(socket, raw, reply, pending, subscriptions);
    });
    socket.on("board:unsubscribe", (raw) => {
      const message = BoardSubscriptionSchema.safeParse(raw);
      if (message.success) {
        const boardId = message.data.boardId.toLowerCase();
        subscriptions.delete(boardId);
        this.events.takeRestore(socket, boardId);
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

  private async recheck(
    socket: EventsSocket,
    boardId: string,
    subscription: Subscription,
    current: () => boolean,
  ) {
    const waiting = boardEventsPendingRoom(boardId);
    const invalidated = invalidatedCheck(boardId);
    if (socket.rooms.has(invalidated)) await socket.leave(invalidated);
    const paused = socket.rooms.has(waiting);
    let role: BoardRole;
    let permanentRole: BoardRole | null | undefined;
    try {
      ({ role, permanentRole } = await this.boards.getSocketAccess(
        socket.data,
        boardId,
      ));
    } catch (error) {
      if (!current()) return;
      if (error instanceof NotFoundException) {
        socket.emit("access:changed", { boardId, role: null });
        await socket.leave(boardEventsChannel(boardId));
        await socket.leave(waiting);
      } else {
        // Рассылки исключают эту комнату, пока права не подтверждены.
        await socket.join([waiting, invalidatedJoin(boardId)]);
        this.logger.warn(`Не удалось перепроверить доступ к доске ${boardId}`);
      }
      return;
    }
    if (!current() || socket.rooms.has(invalidated)) return;
    if (role !== subscription.role)
      socket.emit("access:changed", { boardId, role });
    if (paused) {
      const restored = this.events.takeRestore(socket, boardId);
      if (restored && permanentRole)
        socket.emit("board:version-restored", restored);
      await socket.leave(waiting);
      // После переподключения клиент перечитает также комментарии и метаданные.
      return true;
    }
  }

  private async subscribe(
    socket: EventsSocket,
    raw: unknown,
    reply: (reply: BoardSubscriptionReply) => void,
    pending: Map<string, PendingSubscribes>,
    subscriptions: Map<string, Subscription>,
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
      const answer = await result;
      if (answer.ok && !subscribes.cancelled)
        subscriptions.set(boardId, { role: answer.role, checking: false });
      reply(answer);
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
      if (!joined) this.events.takeRestore(socket, boardId);
      await socket.join(joined ? channel : [channel, pendingRoom]);
      const invalidated = invalidatedJoin(boardId);
      if (socket.rooms.has(invalidated)) await socket.leave(invalidated);
      const previousChecks = [...socket.rooms].filter((room) =>
        room.startsWith(`${channel}:check:`),
      );
      const { role, permanentRole } = await this.boards
        .getSocketAccess(socket.data, boardId)
        .catch(async (error: unknown) => {
          if (
            !subscribes.cancelled &&
            (!joined || error instanceof NotFoundException)
          ) {
            await socket.leave(channel);
            await socket.leave(pendingRoom);
          }
          throw error;
        });
      if (subscribes.cancelled) {
        return { ok: false, error: "Подписку отменили" };
      }
      if (socket.rooms.has(invalidated) || !socket.rooms.has(channel)) {
        if (!joined) {
          await socket.leave(channel);
          await socket.leave(pendingRoom);
        }
        return { ok: false, error: "Не удалось подписаться" };
      }
      const restored = this.events.takeRestore(socket, boardId);
      if (restored && permanentRole)
        socket.emit("board:version-restored", restored);
      await socket.leave(pendingRoom);
      // Повторная подписка на том же сокете уже прошла новую проверку.
      for (const room of previousChecks) await socket.leave(room);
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
