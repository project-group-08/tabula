import { Logger, NotFoundException } from "@nestjs/common";
import { BOARD_EVENTS_NAMESPACE } from "@tabula/contracts/ws";
import { Socket } from "socket.io";
import { afterEach, expect, it, vi } from "vitest";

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
