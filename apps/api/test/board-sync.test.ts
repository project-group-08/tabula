import { NotFoundException } from "@nestjs/common";
import {
  BOARD_DOCUMENT_MAX_BYTES,
  BOARD_ELEMENTS_MAX,
} from "@tabula/contracts/common";
import { presenceColor } from "@tabula/contracts/ws";
import {
  type BroadcastOperator,
  type DefaultEventsMap,
  Server,
} from "socket.io";
import { io } from "socket.io-client";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
} from "y-protocols/awareness";
import * as Y from "yjs";

import { BoardsService } from "../src/modules/boards/boards.service.js";
import { BoardRoomsService } from "../src/modules/boards/sync/board-rooms.service.js";
import {
  BusyBoardDocumentStore,
  InMemoryBoardDocumentStore,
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
  sync,
} from "./board-sockets.js";

let app: Awaited<ReturnType<typeof setupBoardApp>> | undefined;

afterEach(async () => {
  closeSockets();
  await app?.close();
  app = undefined;
  vi.unstubAllEnvs();
});

async function start(
  store = new InMemoryBoardDocumentStore(),
  guestRole: "viewer" | null = null,
) {
  app = await setupBoardApp(mockDatabase(ownerId, guestRole), store);
  return { app, store };
}

function server() {
  if (!app) {
    throw new Error("Сначала start()");
  }
  return app.origin;
}

function open(cookie?: string, origin = appOrigin) {
  return openSocket(server(), { cookie, origin });
}

function connect(cookie = sessionCookie) {
  return connectSocket(server(), cookie);
}

function join(cookie = sessionCookie, roomId = boardId) {
  return joinBoard(server(), cookie, roomId);
}

it("не пускает без сессии и с чужого Origin", async () => {
  await start();

  const errors = await Promise.all(
    [open(), open(sessionCookie, "https://other.example.test")].map((socket) =>
      next<Error>(socket, "connect_error"),
    ),
  );

  for (const error of errors) {
    expect(error).toBeInstanceOf(Error);
  }
});

it("сохраняет правку до рассылки и доставляет её второму участнику", async () => {
  const { store } = await start();
  const first = await join();
  const second = await join();

  const delivered = new Promise<number>((resolve) => {
    second.socket.once("apeiro:update", () => resolve(store.journal.length));
  });
  first.document.getMap("elements").set("sticky", "Идея");

  await expect(delivered).resolves.toBe(1);
  await vi.waitFor(() => {
    expect(second.document.getMap("elements").get("sticky")).toBe("Идея");
  });
});

it("пускает по id доски в верхнем регистре в ту же комнату", async () => {
  await start();
  const first = await join();
  const second = await join(sessionCookie, boardId.toUpperCase());
  const closed = next<string>(second.socket, "apeiro:error");

  first.document.getMap("elements").set("sticky", "Идея");
  await vi.waitFor(() => {
    expect(second.document.getMap("elements").get("sticky")).toBe("Идея");
  });

  const response = await fetch(`${app!.url}/boards/${boardId}`, {
    method: "DELETE",
    headers: { Origin: appOrigin, Cookie: sessionCookie },
  });
  expect(response.status).toBe(204);
  await expect(closed).resolves.toBe("Доску удалили");
});

it("отдаёт при входе сохранённое состояние доски", async () => {
  const store = new InMemoryBoardDocumentStore();
  const saved = new Y.Doc();
  saved.getMap("elements").set("sticky", "Из базы");
  store.snapshot = Y.encodeStateAsUpdate(saved);
  await start(store);

  const { document } = await join();

  expect(document.getMap("elements").get("sticky")).toBe("Из базы");
});

it("не пишет в журнал повтор состояния, которое у сервера уже есть", async () => {
  const { store } = await start();
  const first = await join();
  first.document.getMap("elements").set("sticky", "Идея");
  await vi.waitFor(() => expect(store.journal).toHaveLength(1));

  first.socket.emit("apeiro:update", Y.encodeStateAsUpdate(first.document));
  await join();

  expect(store.journal).toHaveLength(1);
});

it("не применяет правки наблюдателя и отключает его при расхождении", async () => {
  const { store } = await start(undefined, "viewer");
  const owner = await join();
  const viewer = await join(guestCookie);

  // Повтор того, что у сервера уже есть, клиент Apeiro шлёт после каждого входа.
  viewer.socket.emit("apeiro:update", Y.encodeStateAsUpdate(viewer.document));
  await expect(silence(viewer.socket, "apeiro:error")).resolves.toBe(true);

  const rejected = next<string>(viewer.socket, "apeiro:error");
  viewer.document.getMap("elements").set("sticky", "Нельзя");

  await expect(rejected).resolves.toBe("Наблюдатель не может менять доску");
  await expect(silence(owner.socket, "apeiro:update")).resolves.toBe(true);
  expect(store.journal).toEqual([]);
});

it("не синхронизирует наблюдателя, у которого есть свои правки", async () => {
  await start(undefined, "viewer");
  const socket = await connect(guestCookie);
  const document = new Y.Doc();
  document.getMap("elements").set("sticky", "Офлайн");

  await expect(sync(socket, document)).resolves.toEqual({
    ok: false,
    error: "Наблюдатель не может менять доску",
  });
});

it("отказывает во входе на чужую доску и на неверный запрос", async () => {
  await start();
  const socket = await connect(guestCookie);

  await expect(sync(socket, new Y.Doc())).resolves.toEqual({
    ok: false,
    error: "Доска не найдена",
  });
  await expect(
    socket.timeout(2000).emitWithAck("apeiro:sync", { roomId: boardId }),
  ).resolves.toEqual({ ok: false, error: "Неверный запрос синхронизации" });
});

it("не пускает тот же клиент документа со второго сокета", async () => {
  await start();
  const document = new Y.Doc();
  await sync(await connect(), document);

  await expect(sync(await connect(), document)).resolves.toEqual({
    ok: false,
    error: "Этот клиент документа уже подключён",
  });
});

it("обрабатывает входы с одного сокета по очереди и не держит лишних клиентов", async () => {
  const { store } = await start();
  const socket = await connect();
  const first = new Y.Doc();
  const second = new Y.Doc();

  const replies = await Promise.all([
    sync(socket, first),
    sync(socket, second),
  ]);

  expect(replies[0]).toMatchObject({ ok: true });
  expect(replies[1]).toEqual({
    ok: false,
    error: "Для каждой доски и документа нужен отдельный сокет",
  });
  socket.disconnect();
  // Комнату выгрузили, значит, сокет не оставил за собой ни одного участника.
  await vi.waitFor(() => expect(store.compactions).toBe(1));
  await expect(sync(await connect(), second)).resolves.toMatchObject({
    ok: true,
  });
});

it("не раскрывает клиенту текст внутренней ошибки", async () => {
  const { store } = await start();
  vi.spyOn(store, "load").mockRejectedValue(
    new Error("connect ECONNREFUSED 10.0.0.5:5432"),
  );

  await expect(sync(await connect(), new Y.Doc())).resolves.toEqual({
    ok: false,
    error: "Ошибка синхронизации",
  });
});

it("применяет правки по порядку и проверяет доступ одним запросом на пачку", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database, new InMemoryBoardDocumentStore());
  const writer = await join();
  const reader = await join();
  // Проверка доступа медленная: правки за это время копятся в пачку.
  const findBoard = database.board.findFirst.getMockImplementation()!;
  database.board.findFirst.mockImplementation(async (query) => {
    await new Promise((resolve) => setTimeout(resolve, 50));
    return findBoard(query);
  });
  database.board.findFirst.mockClear();

  const list = writer.document.getArray<number>("order");
  for (let index = 0; index < 20; index += 1) {
    list.push([index]);
  }

  await vi.waitFor(() =>
    expect(reader.document.getArray<number>("order").length).toBe(20),
  );
  expect(reader.document.getArray<number>("order").toArray()).toEqual(
    list.toArray(),
  );
  expect(database.board.findFirst.mock.calls.length).toBeLessThan(5);
});

it("пишет правки, пришедшие во время записи в журнал, одной строкой", async () => {
  class SlowJournalStore extends InMemoryBoardDocumentStore {
    override async appendUpdate(boardId: string, update: Uint8Array) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      await super.appendUpdate(boardId, update);
    }
  }
  const { store } = await start(new SlowJournalStore());
  const writer = await join();
  const reader = await join();

  const list = writer.document.getArray<number>("order");
  for (let index = 0; index < 20; index += 1) {
    list.push([index]);
  }

  await vi.waitFor(() =>
    expect(reader.document.getArray<number>("order").length).toBe(20),
  );
  expect(store.journal.length).toBeLessThan(20);
  const saved = new Y.Doc();
  for (const update of store.journal) {
    Y.applyUpdate(saved, update);
  }
  expect(saved.getArray<number>("order").toArray()).toEqual(list.toArray());
});

it("пересылает присутствие с именем из сессии и не даёт писать его за другого", async () => {
  const { app } = await start();
  const first = await join();
  const second = await join();
  const own = new Awareness(first.document);
  onTestFinished(() => own.destroy());
  const checks = vi.spyOn(app.get(BoardsService), "getSocketAccess");
  own.setLocalState({ "apeiro:board": { cursor: { x: 0, y: 0 } } });
  first.socket.emit(
    "apeiro:awareness",
    encodeAwarenessUpdate(own, [first.document.clientID]),
  );
  // Клиент пытается назваться чужим именем и цветом.
  own.setLocalState({
    "apeiro:board": {
      user: { name: "Катя", color: "#000000" },
      cursor: { x: 1, y: 2 },
    },
    other: { user: { name: "Не трогаем" } },
  });

  const received = next<Uint8Array>(second.socket, "apeiro:awareness");
  first.socket.emit(
    "apeiro:awareness",
    encodeAwarenessUpdate(own, [first.document.clientID]),
  );
  const peers = new Awareness(second.document);
  onTestFinished(() => peers.destroy());
  applyAwarenessUpdate(peers, new Uint8Array(await received), "remote");
  expect(checks).toHaveBeenCalledTimes(1);
  expect(peers.getStates().get(first.document.clientID)).toEqual({
    "apeiro:board": {
      user: {
        id: String(ownerId),
        name: "Никита",
        color: presenceColor(ownerId),
        role: "owner",
      },
      cursor: { x: 1, y: 2 },
    },
    other: { user: { name: "Не трогаем" } },
  });

  const stranger = new Awareness(new Y.Doc());
  onTestFinished(() => stranger.destroy());
  stranger.setLocalState({ "apeiro:board": { user: { name: "Чужой" } } });
  const rejected = next<string>(first.socket, "apeiro:error");
  first.socket.emit(
    "apeiro:awareness",
    encodeAwarenessUpdate(stranger, [stranger.clientID]),
  );
  await expect(rejected).resolves.toBe(
    "Присутствие должно описывать только этого участника",
  );
});

it("склеивает журнал, когда с доски уходит последний участник", async () => {
  const { store } = await start();
  const first = await join();
  first.document.getMap("elements").set("sticky", "Идея");
  await vi.waitFor(() => expect(store.journal).toHaveLength(1));

  first.socket.disconnect();

  await vi.waitFor(() => expect(store.compactions).toBe(1));
  expect(store.journal).toEqual([]);
});

it("отключает всех, если правку не удалось сохранить", async () => {
  const { store } = await start();
  const first = await join();
  const second = await join();
  store.failAppend = true;

  const errors = Promise.all([
    next<string>(first.socket, "apeiro:error"),
    next<string>(second.socket, "apeiro:error"),
  ]);
  first.document.getMap("elements").set("sticky", "Идея");

  await expect(errors).resolves.toEqual([
    "Доска недоступна",
    "Доска недоступна",
  ]);
});

it("отключает при потоке изменений и молча режет поток присутствия", async () => {
  await start();
  const { socket, document } = await join();
  const empty = Y.encodeStateAsUpdate(new Y.Doc());

  const closed = next<string>(socket, "apeiro:error");
  for (let index = 0; index < 400; index += 1) {
    socket.emit("apeiro:update", empty);
  }
  await expect(closed).resolves.toBe("Слишком много изменений");
  await vi.waitFor(() => expect(socket.connected).toBe(false));

  const other = await join();
  const watcher = await join();
  const presence = new Awareness(other.document);
  onTestFinished(() => presence.destroy());
  let heard = 0;
  watcher.socket.on("apeiro:awareness", () => {
    heard += 1;
  });
  for (let index = 0; index < 400; index += 1) {
    presence.setLocalState({ "apeiro:board": { cursor: { x: index, y: 0 } } });
    other.socket.emit(
      "apeiro:awareness",
      encodeAwarenessUpdate(presence, [other.document.clientID]),
    );
  }

  await expect(silence(other.socket, "apeiro:error", 300)).resolves.toBe(true);
  await vi.waitFor(() => expect(heard).toBeGreaterThan(0));
  expect(heard).toBeLessThan(200);
  expect(other.socket.connected).toBe(true);
  document.destroy();
});

it("закрывает сокет документа, когда сессию отозвали", async () => {
  vi.stubEnv("SOCKET_SESSION_CHECK_MS", "50");
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const { socket } = await join();

  const closed = next<string>(socket, "apeiro:error");
  database.revokedSessions.add(BigInt(ownerId));

  await expect(closed).resolves.toBe("Сессия истекла");
  await vi.waitFor(() => expect(socket.connected).toBe(false));
});

it("отклоняет правку сверх лимита элементов, а удаление пропускает", async () => {
  const store = new InMemoryBoardDocumentStore();
  const full = new Y.Doc();
  const saved = full.getMap("apeiro:elements");
  full.transact(() => {
    for (let index = 0; index < BOARD_ELEMENTS_MAX; index += 1) {
      saved.set(`e${index}`, index);
    }
  });
  store.snapshot = Y.encodeStateAsUpdate(full);
  await start(store);
  const { socket, document } = await join();
  const elements = document.getMap("apeiro:elements");

  const rejected = next<string>(socket, "apeiro:error");
  elements.set("extra", 1);

  await expect(rejected).resolves.toBe(
    `На доске не больше ${BOARD_ELEMENTS_MAX} элементов`,
  );
  expect(store.journal).toHaveLength(0);

  const second = await join();
  second.document.getMap("apeiro:elements").delete("e0");
  await vi.waitFor(() => expect(store.journal).toHaveLength(1));
});

it("закрывает сокеты доски, когда её удалили", async () => {
  await start();
  const { socket } = await join();
  const closed = next<string>(socket, "apeiro:error");

  const response = await fetch(`${app!.url}/boards/${boardId}`, {
    method: "DELETE",
    headers: { Origin: appOrigin, Cookie: sessionCookie },
  });

  expect(response.status).toBe(204);
  await expect(closed).resolves.toBe("Доску удалили");
});

// Socket.IO в браузере начинает с long-polling, а GET к своему сайту браузер шлёт
// без Origin: пускаем по Sec-Fetch-Site, который ставит сам браузер.
it("пускает браузер без Origin по Sec-Fetch-Site и отклоняет чужой сайт", async () => {
  await start();
  const connectWith = (fetchSite: string) => {
    const socket = io(server(), {
      transports: ["polling"],
      forceNew: true,
      reconnection: false,
      extraHeaders: { cookie: sessionCookie, "sec-fetch-site": fetchSite },
    });
    return new Promise<string>((resolve) => {
      socket.once("connect", () => {
        socket.close();
        resolve("connected");
      });
      socket.once("connect_error", (error) => {
        socket.close();
        resolve(error.message);
      });
    });
  };

  await expect(connectWith("same-origin")).resolves.toBe("connected");
  await expect(connectWith("cross-site")).resolves.toBe("Нет доступа");
});

it("отключает сокет, который слишком часто входит на доску", async () => {
  await start();
  const socket = await connect();
  const document = new Y.Doc();

  const closed = next<string>(socket, "apeiro:error");
  for (let index = 0; index < 10; index += 1) {
    socket.emit(
      "apeiro:sync",
      {
        roomId: boardId,
        clientId: document.clientID,
        update: Y.encodeStateAsUpdate(document),
      },
      () => undefined,
    );
  }

  await expect(closed).resolves.toBe("Слишком много входов на доску");
  await vi.waitFor(() => expect(socket.connected).toBe(false));
});

it("не отвечает успехом на вход, правку из которого не сохранили", async () => {
  const { store } = await start();
  store.failAppend = true;
  const document = new Y.Doc();
  document.getMap("elements").set("sticky", "Идея");

  await expect(sync(await connect(), document)).resolves.toEqual({
    ok: false,
    error: "Доска недоступна",
  });
});

it("не теряет правку, разосланную до ответа на вход", async () => {
  const { app, store } = await start();
  const writer = await join();
  const rooms = app.get(BoardRoomsService);
  const syncClient = rooms.syncClient.bind(rooms);
  vi.spyOn(rooms, "syncClient").mockImplementationOnce(async (...args) => {
    const state = await syncClient(...args);
    writer.document.getMap("elements").set("sticky", "Идея");
    await vi.waitFor(() => expect(store.journal).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    return state;
  });

  const guest = await join();

  await vi.waitFor(() =>
    expect(guest.document.getMap("elements").get("sticky")).toBe("Идея"),
  );
});

it("пускает на доску, пока участники правят без пауз", async () => {
  const store = new BusyBoardDocumentStore();
  const { app } = await start(store);
  await join();
  const room = await app.get(BoardRoomsService).open(boardId);
  store.room = room;
  store.edits = 1_000;
  room.document.getMap("elements").set("sticky", "Идея");

  const guest = await join();

  expect(store.edits).toBeGreaterThan(0);
  expect(guest.document.getMap("elements").get("sticky")).toBe("Идея");
  store.edits = 0;
});

it("после неудачного первого входа освобождает клиент документа и канал", async () => {
  await start(undefined, "viewer");
  const owner = await join();
  const offline = new Y.Doc();
  offline.getMap("elements").set("sticky", "Офлайн");
  const rejected = await connect(guestCookie);

  await expect(sync(rejected, offline)).resolves.toMatchObject({ ok: false });

  const witness = await join();
  const heard = silence(
    rejected,
    "apeiro:update",
    200,
    next(witness.socket, "apeiro:update"),
  );
  owner.document.getMap("elements").set("sticky", "Идея");
  await expect(heard).resolves.toBe(true);

  const retry = new Y.Doc();
  retry.clientID = offline.clientID;
  await expect(sync(await connect(guestCookie), retry)).resolves.toMatchObject({
    ok: true,
  });
});

it("не пускает на доску, доступ к которой закрыли во время входа", async () => {
  const { app } = await start();
  const boards = app.get(BoardsService);
  const getAccess = boards.getAccess.bind(boards);
  vi.spyOn(boards, "getAccess")
    .mockImplementationOnce(getAccess)
    .mockRejectedValueOnce(new NotFoundException("Доска не найдена"));
  const socket = await connect();

  await expect(sync(socket, new Y.Doc())).resolves.toEqual({
    ok: false,
    error: "Доска не найдена",
  });

  const writer = await join();
  const witness = await join();
  const heard = silence(
    socket,
    "apeiro:update",
    200,
    next(witness.socket, "apeiro:update"),
  );
  writer.document.getMap("elements").set("sticky", "Идея");
  await expect(heard).resolves.toBe(true);
});

it("не выгружает доску, пока правка последнего участника не сохранена", async () => {
  class GatedCompactionStore extends InMemoryBoardDocumentStore {
    gate = Promise.resolve();

    override async compactJournal() {
      await this.gate;
      await super.compactJournal();
    }
  }
  const store = new GatedCompactionStore();
  const { app } = await start(store);
  const rooms = app.get(BoardRoomsService);
  const left = vi.spyOn(rooms, "leave");
  const applied = vi.spyOn(rooms, "applyClientUpdate");
  const first = await join();
  let open = () => {};
  store.gate = new Promise((resolve) => {
    open = resolve;
  });
  first.socket.disconnect();
  await vi.waitFor(() => expect(left).toHaveBeenCalledTimes(1));

  const socket = await connect();
  const document = new Y.Doc();
  document.getMap("elements").set("sticky", "Идея");
  socket.emit(
    "apeiro:sync",
    {
      roomId: boardId,
      clientId: document.clientID,
      update: Y.encodeStateAsUpdate(document),
    },
    () => undefined,
  );
  await vi.waitFor(() => expect(applied).toHaveBeenCalledTimes(2));
  socket.disconnect();
  await vi.waitFor(() => expect(left).toHaveBeenCalledTimes(2));
  open();

  await vi.waitFor(() => expect(store.compactions).toBe(2));
  const saved = new Y.Doc();
  Y.applyUpdate(saved, (await store.load()).state!);
  expect(saved.getMap("elements").get("sticky")).toBe("Идея");
});

it("закрывает сокеты удалённой доски, даже если другие серверы не ответили", async () => {
  await start();
  const { socket } = await join();
  const operator: BroadcastOperator<DefaultEventsMap, unknown> =
    Object.getPrototypeOf(new Server().to("probe"));
  const fetchSockets: unknown = Reflect.get(operator, "fetchSockets");
  vi.spyOn(operator, "fetchSockets").mockImplementation(function (
    this: typeof operator,
  ) {
    const flags: unknown = Reflect.get(this, "flags");
    const local =
      typeof flags === "object" &&
      flags !== null &&
      Reflect.get(flags, "local") === true;
    return local && typeof fetchSockets === "function"
      ? Reflect.apply(fetchSockets, this, [])
      : Promise.reject(new Error("timeout reached"));
  });
  const closed = next<string>(socket, "apeiro:error");

  const response = await fetch(`${app!.url}/boards/${boardId}`, {
    method: "DELETE",
    headers: { Origin: appOrigin, Cookie: sessionCookie },
  });

  expect(response.status).toBe(204);
  await expect(closed).resolves.toBe("Доску удалили");
});

it("отклоняет правку, после которой документ доски больше лимита", async () => {
  const { store } = await start();
  const { socket, document } = await join();
  const elements = document.getMap("apeiro:elements");

  elements.set("first", "x".repeat(5 * 1024 * 1024));
  await vi.waitFor(() => expect(store.journal).toHaveLength(1));
  const rejected = next<string>(socket, "apeiro:error");
  elements.set("second", "y".repeat(5 * 1024 * 1024));

  await expect(rejected).resolves.toBe("Доска слишком большая");
  expect(store.journal).toHaveLength(1);
});

it("не пропускает сверх лимита правки, которые ждут пропущенную", async () => {
  const { app, store } = await start();
  const socket = await connect();
  const document = new Y.Doc();
  await sync(socket, document);
  const applied = vi.spyOn(app.get(BoardRoomsService), "applyClientUpdate");
  const updates: Uint8Array[] = [];
  document.on("update", (update: Uint8Array) => updates.push(update));
  const elements = document.getMap("apeiro:elements");
  elements.set("first", "x".repeat(3 * 1024 * 1024));
  elements.set("second", "y".repeat(3 * 1024 * 1024));
  elements.set("third", "z".repeat(3 * 1024 * 1024));
  const [first, second, third] = updates;

  socket.emit("apeiro:update", second);
  socket.emit("apeiro:update", third);
  await vi.waitFor(() => expect(applied).toHaveReturnedTimes(2));
  const rejected = next<string>(socket, "apeiro:error");
  socket.emit("apeiro:update", first);

  await expect(rejected).resolves.toBe("Доска слишком большая");
  const stored = store.journal.reduce((sum, part) => sum + part.byteLength, 0);
  expect(stored).toBeLessThanOrEqual(BOARD_DOCUMENT_MAX_BYTES);
});

it("отключает сокет, у которого копится слишком много необработанных правок", async () => {
  const { app } = await start();
  const { socket } = await join();
  vi.spyOn(app.get(BoardsService), "getAccess").mockReturnValue(
    new Promise(() => undefined),
  );

  const closed = next<string>(socket, "apeiro:error");
  for (let index = 0; index < 4; index += 1) {
    socket.emit("apeiro:update", new Uint8Array(6 * 1024 * 1024));
  }

  await expect(closed).resolves.toBe("Слишком много изменений");
  await vi.waitFor(() => expect(socket.connected).toBe(false));
});

it("учитывает понижение роли за время загрузки состояния синхронизации", async () => {
  const db = mockDatabase(ownerId, "editor");
  const store = new InMemoryBoardDocumentStore();
  app = await setupBoardApp(db, store);
  await join();
  const guest = await connect(guestCookie);
  const offline = new Y.Doc();
  offline.getMap("apeiro:elements").set("sticky", "Правка");
  const rooms = app.get(BoardRoomsService);
  const synchronize = rooms.syncClient.bind(rooms);
  vi.spyOn(rooms, "syncClient").mockImplementationOnce((...args) => {
    db.members.set(guestId, "viewer");
    return synchronize(...args);
  });
  await expect(sync(guest, offline)).resolves.toMatchObject({ ok: false });
  expect(store.journal).toHaveLength(0);
  expect(
    (await rooms.open(boardId)).document.getMap("apeiro:elements").size,
  ).toBe(0);
});

it("не шлёт правки доски, пока повторно проверяет доступ", async () => {
  const { app } = await start(undefined, "viewer");
  const owner = await join();
  const watcher = await join();
  const guest = await connect(guestCookie);
  const boards = app.get(BoardsService);
  const getAccess = boards.getAccess.bind(boards);
  vi.spyOn(boards, "getAccess")
    .mockImplementationOnce(getAccess)
    .mockImplementationOnce(async () => {
      owner.document.getMap("apeiro:elements").set("sticky", "Идея");
      await vi.waitFor(() =>
        expect(watcher.document.getMap("apeiro:elements").get("sticky")).toBe(
          "Идея",
        ),
      );
      throw new NotFoundException("Доска не найдена");
    });
  const heard = vi.fn<() => void>();
  guest.on("apeiro:update", heard);

  await expect(sync(guest, new Y.Doc())).resolves.toEqual({
    ok: false,
    error: "Доска не найдена",
  });
  expect(heard).not.toHaveBeenCalled();
});

it("не публикует присутствие участника, доступ которого закрыли", async () => {
  const { app } = await start(undefined, "viewer");
  const owner = await join();
  const guest = await join(guestCookie);
  vi.spyOn(app.get(BoardsService), "getAccess").mockRejectedValue(
    new NotFoundException("Доска не найдена"),
  );
  const now = Date.now();
  vi.spyOn(Date, "now").mockReturnValue(now + 11_000);
  const presence = new Awareness(guest.document);
  onTestFinished(() => presence.destroy());
  presence.setLocalState({ cursor: { x: 1, y: 2 } });

  const heard = silence(owner.socket, "apeiro:awareness", 300);
  const closed = next<string>(guest.socket, "apeiro:error");
  guest.socket.emit(
    "apeiro:awareness",
    encodeAwarenessUpdate(presence, [guest.document.clientID]),
  );

  await expect(closed).resolves.toBe("Доска не найдена");
  await expect(heard).resolves.toBe(true);
  await vi.waitFor(() => expect(guest.socket.connected).toBe(false));
});

it("прекращает выдачу документа, если фоновая проверка не подтвердила доступ", async () => {
  const { app } = await start();
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    const { socket } = await join();
    vi.spyOn(app.get(BoardsService), "getSocketAccess").mockRejectedValueOnce(
      new Error("БД недоступна"),
    );
    await vi.advanceTimersByTimeAsync(30_000);
    await vi.waitFor(() => expect(socket.connected).toBe(false));
  } finally {
    vi.useRealTimers();
  }
});

it("отключает молчащий сокет, доступ которого закрыли", async () => {
  const { app } = await start();
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  try {
    const { socket } = await join();
    vi.spyOn(app.get(BoardsService), "getAccess").mockRejectedValue(
      new NotFoundException("Доска не найдена"),
    );

    const closed = next<string>(socket, "apeiro:error");
    await vi.advanceTimersByTimeAsync(30_000);

    await expect(closed).resolves.toBe("Доска не найдена");
  } finally {
    vi.useRealTimers();
  }
});

it("не проверяет доступ сокета, который отключился во время входа", async () => {
  const { app } = await start(undefined, "viewer");
  await join();
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  try {
    const guest = await connect(guestCookie);
    const boards = app.get(BoardsService);
    const getAccess = boards.getAccess.bind(boards);
    const rooms = app.get(BoardRoomsService);
    const left = vi.spyOn(rooms, "leave");
    const access = vi
      .spyOn(boards, "getAccess")
      .mockImplementationOnce(getAccess)
      .mockImplementationOnce(async (...args) => {
        guest.disconnect();
        await vi.waitFor(() => expect(left).toHaveBeenCalledTimes(1));
        return getAccess(...args);
      });
    const syncClient = vi.spyOn(rooms, "syncClient");

    await expect(sync(guest, new Y.Doc())).rejects.toThrow(
      "socket has been disconnected",
    );
    await vi.waitFor(() => expect(access).toHaveBeenCalledTimes(2));
    await access.mock.results[1]?.value;
    await Promise.allSettled(syncClient.mock.results.map(({ value }) => value));
    await vi.advanceTimersByTimeAsync(30_000);

    expect(access).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});
