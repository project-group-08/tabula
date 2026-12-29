import { Logger, NotFoundException } from "@nestjs/common";
import {
  BOARD_EVENTS_NAMESPACE,
  type AccessChanged,
} from "@tabula/contracts/ws";
import { Socket } from "socket.io";
import { afterEach, expect, it, vi } from "vitest";

import { SessionLinks } from "../src/modules/auth/session-links.js";
import { BoardAccessNotifier } from "../src/modules/boards/access/board-access.notifier.js";
import { BoardsService } from "../src/modules/boards/boards.service.js";
import { BoardEventsService } from "../src/modules/boards/events/board-events.service.js";
import { BoardRoomsService } from "../src/modules/boards/sync/board-rooms.service.js";
import {
  appOrigin,
  boardId,
  guestCookie,
  guestId,
  mockDatabase,
  ownerId,
  sessionCookie,
  setupBoardApp,
} from "./board-app.js";
import {
  closeSockets,
  connectSocket,
  joinBoard,
  next,
  openSocket,
  silence,
} from "./board-sockets.js";

let app: Awaited<ReturnType<typeof setupBoardApp>> | undefined;

afterEach(async () => {
  vi.useRealTimers();
  closeSockets();
  await app?.close();
  app = undefined;
  vi.unstubAllEnvs();
});

async function subscribe(cookie = sessionCookie, id = boardId) {
  const socket = await connectSocket(
    app!.origin,
    cookie,
    BOARD_EVENTS_NAMESPACE,
  );
  const result: unknown = await socket
    .timeout(2000)
    .emitWithAck("board:subscribe", { boardId: id });
  return { socket, result };
}

it("подписывает на доску и отвечает ролью", async () => {
  app = await setupBoardApp(mockDatabase());

  const { result } = await subscribe();

  expect(result).toEqual({ ok: true, role: "owner" });
});

it("не подписывает на чужую доску и не пускает с чужого Origin", async () => {
  app = await setupBoardApp(mockDatabase());

  const { result } = await subscribe(guestCookie);
  expect(result).toEqual({ ok: false, error: "Доска не найдена" });

  const stranger = openSocket(app.origin, {
    cookie: sessionCookie,
    origin: "https://other.example.test",
    namespace: BOARD_EVENTS_NAMESPACE,
  });
  await expect(next<Error>(stranger, "connect_error")).resolves.toBeInstanceOf(
    Error,
  );
});

it("сообщает подписчикам о переименовании", async () => {
  app = await setupBoardApp(mockDatabase());
  const { socket } = await subscribe();

  const changed = next<unknown>(socket, "board:meta-changed");
  await fetch(`${app.url}/boards/${boardId}`, {
    method: "PATCH",
    headers: {
      Origin: appOrigin,
      Cookie: sessionCookie,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ title: "Ретро" }),
  });

  await expect(changed).resolves.toEqual({ boardId, title: "Ретро" });
});

it("подписывает и отписывает по id доски в верхнем регистре", async () => {
  app = await setupBoardApp(mockDatabase());
  const { socket } = await subscribe(sessionCookie, boardId.toUpperCase());

  const changed = next<unknown>(socket, "board:meta-changed");
  expect((await rename("Ретро")).status).toBe(200);
  await expect(changed).resolves.toEqual({ boardId, title: "Ретро" });

  socket.emit("board:unsubscribe", { boardId: boardId.toUpperCase() });
  await socket
    .timeout(2000)
    .emitWithAck("board:subscribe", { boardId: crypto.randomUUID() });
  const renamed = rename("Итоги");
  const heard = silence(socket, "board:meta-changed", 200, renamed);
  expect((await renamed).status).toBe(200);
  await expect(heard).resolves.toBe(true);
});

it("при отзыве доступа шлёт access:changed и отключает от документа", async () => {
  app = await setupBoardApp(mockDatabase(ownerId, "editor"));
  const { socket: events } = await subscribe(guestCookie);
  const { socket: document } = await joinBoard(app.origin, guestCookie);

  const changed = next<unknown>(events, "access:changed");
  const closed = next<string>(document, "apeiro:error");
  await app.get(BoardAccessNotifier).accessChanged(boardId, guestId, null);

  await expect(changed).resolves.toEqual({ boardId, role: null });
  await expect(closed).resolves.toBe("Доступ к доске закрыт");
});

it("отключает от документа только после рассылки access:changed", async () => {
  app = await setupBoardApp(mockDatabase(ownerId, "editor"));
  let notified = () => {};
  vi.spyOn(app.get(BoardEventsService), "notifyAccessChanged").mockReturnValue(
    new Promise<void>((resolve) => {
      notified = resolve;
    }),
  );
  const disconnect = vi
    .spyOn(app.get(BoardRoomsService), "disconnectUser")
    .mockResolvedValue(undefined);

  const revoked = app
    .get(BoardAccessNotifier)
    .accessChanged(boardId, guestId, null);
  expect(disconnect).not.toHaveBeenCalled();
  notified();
  await revoked;

  expect(disconnect).toHaveBeenCalledWith(boardId, guestId);
});

it("отключает канал событий, когда сессию отозвали", async () => {
  vi.stubEnv("SOCKET_SESSION_CHECK_MS", "50");
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const { socket } = await subscribe();

  const closed = next<string>(socket, "disconnect");
  database.revokedSessions.add(BigInt(ownerId));

  await expect(closed).resolves.toBe("io server disconnect");
});

it("сообщает о возврате к роли наблюдателя после потери привязки ссылки", async () => {
  const database = mockDatabase(ownerId, "viewer");
  const shareLink = {
    findUnique: () => Promise.resolve({ role: "editor" }),
  };
  const withLinks = { ...database, shareLink };
  app = await setupBoardApp(withLinks);
  const link = vi
    .spyOn(app.get(SessionLinks), "get")
    .mockResolvedValue(crypto.randomUUID());
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const { socket, result } = await subscribe(guestCookie);
  expect(result).toEqual({ ok: true, role: "editor" });
  const changed = vi.fn<(message: AccessChanged) => void>();
  socket.on("access:changed", changed);
  link.mockResolvedValue(null);
  await vi.advanceTimersByTimeAsync(30_000);
  await vi.waitFor(() =>
    expect(changed).toHaveBeenCalledWith({ boardId, role: "viewer" }),
  );
  await vi.advanceTimersByTimeAsync(30_000);
  await expect(silence(socket, "access:changed")).resolves.toBe(true);
  expect(changed).toHaveBeenCalledTimes(1);
});

it("при сбое БД приостанавливает события и восстанавливает подписку после проверки", async () => {
  app = await setupBoardApp(mockDatabase());
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const { socket } = await subscribe();
  const changed = vi.fn<(message: AccessChanged) => void>();
  socket.on("access:changed", changed);
  vi.spyOn(app.get(BoardsService), "getSocketAccess").mockRejectedValueOnce(
    new Error("БД недоступна"),
  );
  const events = app.get(BoardEventsService);
  await vi.advanceTimersByTimeAsync(30_000);
  const blocked = silence(socket, "board:version-created");
  events.emit(boardId, "board:version-created", { boardId });
  await expect(blocked).resolves.toBe(true);
  expect(changed).not.toHaveBeenCalled();
  const reconnect = next(socket, "disconnect");
  await vi.advanceTimersByTimeAsync(30_000);
  await expect(reconnect).resolves.toBe("io server disconnect");
  const fresh = await subscribe();
  const received = next(fresh.socket, "board:version-created");
  events.emit(boardId, "board:version-created", { boardId });
  await expect(received).resolves.toEqual({ boardId });
});

it("перед переподпиской учитывает восстановление каждой доски на сокете", async () => {
  const db = mockDatabase();
  const other = crypto.randomUUID();
  db.boards.set(other, { ...db.boards.get(boardId)!, id: other });
  app = await setupBoardApp(db);
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const { socket } = await subscribe();
  await socket.timeout(2000).emitWithAck("board:subscribe", { boardId: other });
  const events = app.get(BoardEventsService);
  const restored = vi.fn<(message: { boardId: string }) => void>();
  socket.on("board:version-restored", restored);
  for (const id of [boardId, other]) {
    events.markConnections(id, "check");
    events.pauseDelivery(id, "check");
    events.clearMark("check");
    events.versionRestored({
      boardId: id,
      versionId: crypto.randomUUID(),
      versionCreatedAt: new Date().toISOString(),
      restoredBy: { id: ownerId, name: "Никита" },
    });
  }
  const closed = next(socket, "disconnect");
  await vi.advanceTimersByTimeAsync(30_000);
  await closed;
  expect(
    restored.mock.calls.map(([message]) => message.boardId).sort(),
  ).toEqual([boardId, other].sort());
});

it("устаревшая проверка не снимает новую паузу после отзыва", async () => {
  const db = mockDatabase(ownerId, "viewer");
  app = await setupBoardApp(db);
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const { socket } = await subscribe(guestCookie);
  const events = app.get(BoardEventsService);
  const boards = app.get(BoardsService);
  const check = boards.getSocketAccess.bind(boards);
  vi.spyOn(boards, "getSocketAccess")
    .mockRejectedValueOnce(new Error("БД"))
    .mockImplementationOnce(async (...args) => {
      const stale = await check(...args);
      db.members.delete(guestId);
      events.markConnections(boardId, "snapshot");
      events.pauseDelivery(boardId, "snapshot");
      events.clearMark("snapshot");
      return stale;
    });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(db.members.has(guestId)).toBe(false);
  const blocked = silence(socket, "board:version-created");
  events.emit(boardId, "board:version-created", { boardId });
  await expect(blocked).resolves.toBe(true);
  const revoked = next(socket, "access:changed");
  await vi.advanceTimersByTimeAsync(30_000);
  await expect(revoked).resolves.toEqual({ boardId, role: null });
});

it("повторяет пересчёт после сбоя уведомления об отзыве ссылки на обоих каналах", async () => {
  const database = mockDatabase();
  const shareLink = {
    findUnique: vi
      .fn<() => Promise<{ role: string } | null>>()
      .mockResolvedValue({ role: "viewer" }),
  };
  const withLinks = { ...database, shareLink };
  app = await setupBoardApp(withLinks);
  vi.spyOn(app.get(SessionLinks), "get").mockResolvedValue(crypto.randomUUID());
  const { socket } = await subscribe(guestCookie);
  const document = await joinBoard(app.origin, guestCookie);
  shareLink.findUnique.mockResolvedValue(null);
  const changed = next(socket, "access:changed");
  const closed = next(document.socket, "disconnect");
  vi.spyOn(app.get(BoardEventsService), "refreshAccess").mockRejectedValueOnce(
    new Error("Redis"),
  );
  vi.spyOn(app.get(BoardRoomsService), "refreshAccess").mockRejectedValueOnce(
    new Error("Redis"),
  );
  await app.get(BoardAccessNotifier).refresh("board", boardId.toUpperCase());
  await expect(changed).resolves.toEqual({ boardId, role: null });
  await expect(closed).resolves.toBe("io server disconnect");
});

it("при повторном сбое пересчёта блокирует обе рассылки до проверки прав", async () => {
  const database = mockDatabase(ownerId, "viewer");
  app = await setupBoardApp(database);
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const { socket } = await subscribe(guestCookie);
  const document = await joinBoard(app.origin, guestCookie);
  database.members.delete(guestId);
  const errors = vi.fn<(reason: string) => void>();
  document.socket.on("apeiro:error", errors);
  const events = app.get(BoardEventsService);
  vi.spyOn(events, "refreshAccess").mockRejectedValue(new Error("Redis"));
  vi.spyOn(app.get(BoardRoomsService), "refreshAccess").mockRejectedValue(
    new Error("Redis"),
  );
  await expect(
    app.get(BoardAccessNotifier).refresh("board", boardId),
  ).rejects.toThrow("Не удалось обновить подключения");
  const blocked = silence(socket, "board:version-created");
  events.emit(boardId, "board:version-created", { boardId });
  await expect(blocked).resolves.toBe(true);
  expect(document.socket.connected).toBe(false);
  expect(errors).toHaveBeenCalledWith("Не удалось проверить доступ к доске");
  const revoked = next(socket, "access:changed");
  await vi.advanceTimersByTimeAsync(30_000);
  await expect(revoked).resolves.toEqual({ boardId, role: null });
});

it("запоздалый сбой не затрагивает новые подключения к той же доске", async () => {
  app = await setupBoardApp(mockDatabase());
  const events = app.get(BoardEventsService);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const checking = vi
    .spyOn(events, "refreshAccess")
    .mockImplementation(async () => {
      await gate;
      throw new Error("Redis");
    });
  vi.spyOn(app.get(BoardRoomsService), "refreshAccess").mockRejectedValue(
    new Error("Redis"),
  );
  const refresh = app.get(BoardAccessNotifier).refresh("board", boardId);
  await vi.waitFor(() => expect(checking).toHaveBeenCalled());
  const { socket } = await subscribe();
  const document = await joinBoard(app.origin);
  release();
  await expect(refresh).rejects.toThrow("Не удалось обновить подключения");
  const received = next(socket, "board:version-created");
  events.emit(boardId, "board:version-created", { boardId });
  await expect(received).resolves.toEqual({ boardId });
  expect(document.socket.connected).toBe(true);
});

it("сбой проверки подписок не отключает проверенный сокет документа", async () => {
  app = await setupBoardApp(mockDatabase());
  const document = await joinBoard(app.origin);
  const rooms = app.get(BoardRoomsService);
  const refresh = vi.spyOn(rooms, "refreshAccess");
  const disconnect = vi.spyOn(rooms, "disconnectUnverified");
  vi.spyOn(app.get(BoardEventsService), "refreshAccess").mockRejectedValue(
    new Error("Redis"),
  );
  await expect(
    app.get(BoardAccessNotifier).refresh("board", boardId),
  ).rejects.toThrow("Не удалось обновить подключения");
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(disconnect).not.toHaveBeenCalled();
  expect(document.socket.connected).toBe(true);
});

it("ограничивает частоту подписок", async () => {
  app = await setupBoardApp(mockDatabase());
  const { socket } = await subscribe();

  const results = await Promise.all(
    Array.from({ length: 40 }, () =>
      socket.timeout(2000).emitWithAck("board:subscribe", { boardId }),
    ),
  );

  expect(results).toContainEqual({
    ok: false,
    error: "Слишком много запросов",
  });
});

function rename(title: string) {
  return fetch(`${app!.url}/boards/${boardId}`, {
    method: "PATCH",
    headers: {
      Origin: appOrigin,
      Cookie: sessionCookie,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ title }),
  });
}

it("отменяет подписку, если отписка пришла раньше ответа", async () => {
  app = await setupBoardApp(mockDatabase());
  const socket = await connectSocket(
    app.origin,
    sessionCookie,
    BOARD_EVENTS_NAMESPACE,
  );
  const boards = app.get(BoardsService);
  const getAccess = boards.getAccess.bind(boards);
  let unsubscribed = () => {};
  const gate = new Promise<void>((resolve) => {
    unsubscribed = resolve;
  });
  vi.spyOn(boards, "getAccess").mockImplementationOnce(async (...args) => {
    await gate;
    return getAccess(...args);
  });

  const reply = socket
    .timeout(2000)
    .emitWithAck("board:subscribe", { boardId });
  socket.emit("board:unsubscribe", { boardId });
  await socket
    .timeout(2000)
    .emitWithAck("board:subscribe", { boardId: crypto.randomUUID() });
  unsubscribed();

  await expect(reply).resolves.toEqual({
    ok: false,
    error: "Подписку отменили",
  });
  const renamed = rename("Ретро");
  const heard = silence(socket, "board:meta-changed", 200, renamed);
  expect((await renamed).status).toBe(200);
  await expect(heard).resolves.toBe(true);
});

it("отменяет подписку, если отписка пришла во время второй проверки доступа", async () => {
  app = await setupBoardApp(mockDatabase());
  const socket = await connectSocket(
    app.origin,
    sessionCookie,
    BOARD_EVENTS_NAMESPACE,
  );
  const boards = app.get(BoardsService);
  const getAccess = boards.getAccess.bind(boards);
  vi.spyOn(boards, "getAccess")
    .mockImplementationOnce(getAccess)
    .mockImplementationOnce(async (...args) => {
      socket.emit("board:unsubscribe", { boardId });
      await socket
        .timeout(2000)
        .emitWithAck("board:subscribe", { boardId: crypto.randomUUID() });
      return getAccess(...args);
    });

  await expect(
    socket.timeout(2000).emitWithAck("board:subscribe", { boardId }),
  ).resolves.toEqual({ ok: false, error: "Подписку отменили" });
  const renamed = rename("Ретро");
  const heard = silence(socket, "board:meta-changed", 200, renamed);
  expect((await renamed).status).toBe(200);
  await expect(heard).resolves.toBe(true);
});

it("не шлёт события доски, пока повторно проверяет доступ", async () => {
  app = await setupBoardApp(mockDatabase());
  const socket = await connectSocket(
    app.origin,
    sessionCookie,
    BOARD_EVENTS_NAMESPACE,
  );
  const events = app.get(BoardEventsService);
  const boards = app.get(BoardsService);
  const getAccess = boards.getAccess.bind(boards);
  vi.spyOn(boards, "getAccess")
    .mockImplementationOnce(getAccess)
    .mockImplementationOnce(() => {
      events.emit(boardId, "board:version-created", { boardId });
      return Promise.reject(new NotFoundException("Доска не найдена"));
    });
  const heard = vi.fn<() => void>();
  socket.on("board:version-created", heard);

  await expect(
    socket.timeout(2000).emitWithAck("board:subscribe", { boardId }),
  ).resolves.toEqual({ ok: false, error: "Доска не найдена" });
  expect(heard).not.toHaveBeenCalled();
});

it("не отписывает новую подписку, когда отменённая падает", async () => {
  vi.spyOn(Logger.prototype, "error").mockReturnValue(undefined);
  app = await setupBoardApp(mockDatabase());
  const socket = await connectSocket(
    app.origin,
    sessionCookie,
    BOARD_EVENTS_NAMESPACE,
  );
  const boards = app.get(BoardsService);
  const getAccess = boards.getAccess.bind(boards);
  let resubscribed: Promise<unknown> | undefined;
  vi.spyOn(boards, "getAccess")
    .mockImplementationOnce(getAccess)
    .mockImplementationOnce(async () => {
      socket.emit("board:unsubscribe", { boardId });
      resubscribed = socket
        .timeout(2000)
        .emitWithAck("board:subscribe", { boardId });
      await resubscribed;
      throw new Error("connection refused");
    });

  await expect(
    socket.timeout(2000).emitWithAck("board:subscribe", { boardId }),
  ).resolves.toEqual({ ok: false, error: "Не удалось подписаться" });
  await expect(resubscribed).resolves.toEqual({ ok: true, role: "owner" });
  const changed = next<unknown>(socket, "board:meta-changed");
  expect((await rename("Ретро")).status).toBe(200);
  await expect(changed).resolves.toEqual({ boardId, title: "Ретро" });
});

it("не отписывает действующую подписку, когда повторная падает", async () => {
  vi.spyOn(Logger.prototype, "error").mockReturnValue(undefined);
  app = await setupBoardApp(mockDatabase());
  const { socket, result } = await subscribe();
  expect(result).toEqual({ ok: true, role: "owner" });
  const boards = app.get(BoardsService);
  const getAccess = boards.getAccess.bind(boards);
  vi.spyOn(boards, "getAccess")
    .mockImplementationOnce(getAccess)
    .mockRejectedValueOnce(new Error("connection refused"));

  await expect(
    socket.timeout(2000).emitWithAck("board:subscribe", { boardId }),
  ).resolves.toEqual({ ok: false, error: "Не удалось подписаться" });
  const changed = next<unknown>(socket, "board:meta-changed");
  expect((await rename("Ретро")).status).toBe(200);
  await expect(changed).resolves.toEqual({ boardId, title: "Ретро" });
});

it("не отписывает параллельную подписку, когда другая падает", async () => {
  vi.spyOn(Logger.prototype, "error").mockReturnValue(undefined);
  app = await setupBoardApp(mockDatabase());
  const socket = await connectSocket(
    app.origin,
    sessionCookie,
    BOARD_EVENTS_NAMESPACE,
  );
  const join = vi.spyOn(Socket.prototype, "join");
  const boards = app.get(BoardsService);
  const getAccess = boards.getAccess.bind(boards);
  let failed = false;
  vi.spyOn(boards, "getAccess").mockImplementation(async (...args) => {
    const fail = !failed && join.mock.calls.length > 0;
    failed ||= fail;
    await new Promise((resolve) => setTimeout(resolve, 20));
    if (fail) {
      throw new Error("connection refused");
    }
    return getAccess(...args);
  });

  const replies = await Promise.all([
    socket.timeout(2000).emitWithAck("board:subscribe", { boardId }),
    socket.timeout(2000).emitWithAck("board:subscribe", { boardId }),
  ]);

  expect(replies).toEqual([
    { ok: false, error: "Не удалось подписаться" },
    { ok: true, role: "owner" },
  ]);
  const changed = next<unknown>(socket, "board:meta-changed");
  expect((await rename("Ретро")).status).toBe(200);
  await expect(changed).resolves.toEqual({ boardId, title: "Ретро" });
});

it("не запоминает отписки от досок без подписки", async () => {
  app = await setupBoardApp(mockDatabase());
  const socket = await connectSocket(
    app.origin,
    sessionCookie,
    BOARD_EVENTS_NAMESPACE,
  );
  const others = Array.from({ length: 3 }, () => crypto.randomUUID());
  const set = vi.spyOn(Map.prototype, "set");

  for (const other of others) {
    socket.emit("board:unsubscribe", { boardId: other });
  }
  await socket.timeout(2000).emitWithAck("board:subscribe", { boardId });

  expect(set.mock.calls.filter(([key]) => others.includes(key))).toEqual([]);
});

it("не подписывает на доску, доступ к которой закрыли во время подписки", async () => {
  app = await setupBoardApp(mockDatabase());
  const boards = app.get(BoardsService);
  const getAccess = boards.getAccess.bind(boards);
  vi.spyOn(boards, "getAccess")
    .mockImplementationOnce(getAccess)
    .mockRejectedValueOnce(new NotFoundException("Доска не найдена"));

  const { socket, result } = await subscribe();

  expect(result).toEqual({ ok: false, error: "Доска не найдена" });
  const renamed = rename("Ретро");
  const heard = silence(socket, "board:meta-changed", 200, renamed);
  expect((await renamed).status).toBe(200);
  await expect(heard).resolves.toBe(true);
});
