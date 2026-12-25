import { EventEmitter } from "node:events";

import { afterEach, beforeEach, expect, it, vi } from "vitest";

type Emitted = { event: string; args: unknown[] };

// Фейковый транспорт: тот же интерфейс, что у сокета socket.io-client, без сети.
class FakeSocket extends EventEmitter {
  connected = false;
  active = false;
  emitted: Emitted[] = [];
  subscribeReply: unknown = { ok: true, role: "editor" };

  connect() {
    this.connected = true;
    this.active = true;
    super.emit("connect");
    return this;
  }

  disconnect() {
    this.connected = false;
    this.active = false;
    return this;
  }

  override emit(event: string, ...args: unknown[]) {
    this.emitted.push({
      event,
      args: args.filter((a) => typeof a !== "function"),
    });
    const reply = args.find((a) => typeof a === "function");
    if (event === "board:subscribe" && typeof reply === "function") {
      reply(this.subscribeReply);
    }
    return true;
  }

  receive(event: string, payload: unknown) {
    super.emit(event, payload);
  }
}

const sockets = vi.hoisted(() => ({
  created: [] as unknown[],
  namespaces: [] as string[],
}));
const refreshSession = vi.hoisted(() =>
  vi.fn<() => Promise<void>>(() => Promise.resolve()),
);

vi.mock("socket.io-client", () => ({
  io: (namespace: string) => {
    sockets.namespaces.push(namespace);
    const socket = new FakeSocket();
    sockets.created.push(socket);
    return socket;
  },
}));
vi.mock("./auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./auth")>()),
  refreshSession,
}));

const first = "0b8f2f6c-3f8e-4c41-9a5e-6a3f1c2d4e5f";
const second = "1c9a3a7d-4a9f-4d52-8b4a-7b4a2d3e5f60";

async function load() {
  const { subscribeBoardEvents } = await import("./board-events");
  return subscribeBoardEvents;
}

function socket() {
  return sockets.created.at(-1) as FakeSocket;
}

beforeEach(() => {
  vi.resetModules();
  sockets.created.length = 0;
  sockets.namespaces.length = 0;
});
afterEach(() => refreshSession.mockClear());

it("входит в канал доски и отдаёт события только её подписчикам", async () => {
  const subscribe = await load();
  const onFirst = vi.fn<(message: unknown) => void>();
  const onSecond = vi.fn<(message: unknown) => void>();
  subscribe(first, { onMetaChanged: onFirst });
  subscribe(second, { onMetaChanged: onSecond });

  socket().receive("board:meta-changed", { boardId: first, title: "План" });

  expect(sockets.namespaces).toEqual(["/events"]);
  expect(socket().emitted).toEqual([
    { event: "board:subscribe", args: [{ boardId: first }] },
    { event: "board:subscribe", args: [{ boardId: second }] },
  ]);
  expect(onFirst).toHaveBeenCalledWith({ boardId: first, title: "План" });
  expect(onSecond).not.toHaveBeenCalled();
});

it("после паузы перечитывает данные только восстановленной подписки", async () => {
  const subscribe = await load();
  const onSubscribed = vi.fn<() => void>();
  subscribe(first, { onSubscribed });
  onSubscribed.mockClear();
  socket().receive("board:resumed", { boardId: second });
  socket().receive("board:resumed", {});
  expect(onSubscribed).not.toHaveBeenCalled();
  socket().receive("board:resumed", { boardId: first });
  expect(onSubscribed).toHaveBeenCalledTimes(1);
});

it("пропускает событие, которое не прошло схему", async () => {
  const subscribe = await load();
  const onAccessChanged = vi.fn<(message: unknown) => void>();
  subscribe(first, { onAccessChanged });

  socket().receive("access:changed", { boardId: first, role: "admin" });

  expect(onAccessChanged).not.toHaveBeenCalled();
});

it("сообщает об отказе сервера впустить в канал", async () => {
  const subscribe = await load();
  const onSubscribeDenied = vi.fn<(error: string) => void>();
  subscribe(first, {});
  socket().subscribeReply = { ok: false, error: "Нет доступа" };
  socket().disconnect();

  subscribe(first, { onSubscribeDenied });

  expect(onSubscribeDenied).toHaveBeenCalledWith("Нет доступа");
});

it("просит перечитать данные при каждом входе в канал, и при первом тоже", async () => {
  const subscribe = await load();
  const onSubscribed = vi.fn<() => void>();
  const onLater = vi.fn<() => void>();
  subscribe(first, { onSubscribed });
  subscribe(first, { onSubscribed: onLater });
  expect(onSubscribed).toHaveBeenCalledTimes(1);
  expect(onLater).not.toHaveBeenCalled();

  socket().disconnect();
  socket().connect();

  expect(onSubscribed).toHaveBeenCalledTimes(2);
  expect(onLater).toHaveBeenCalledTimes(1);
});

it("выходит из канала после последней отписки и закрывает сокет", async () => {
  const subscribe = await load();
  const leaveA = subscribe(first, {});
  const leaveB = subscribe(first, {});

  leaveA();
  expect(socket().connected).toBe(true);
  leaveB();

  expect(socket().emitted.at(-1)).toEqual({
    event: "board:unsubscribe",
    args: [{ boardId: first }],
  });
  expect(socket().connected).toBe(false);
});

it("после отказа в подключении обновляет сессию один раз и подключается снова", async () => {
  const subscribe = await load();
  subscribe(first, {});
  const events = socket();
  events.disconnect();
  const connect = vi.spyOn(events, "connect");

  events.receive("connect_error", new Error("Нет доступа"));
  events.receive("connect_error", new Error("Нет доступа"));
  await vi.waitFor(() => expect(connect).toHaveBeenCalledTimes(1));

  expect(refreshSession).toHaveBeenCalledTimes(1);
});

it("после сбоя сети при обновлении сессии пробует подключиться снова", async () => {
  vi.useFakeTimers();
  try {
    const subscribe = await load();
    subscribe(first, {});
    const events = socket();
    events.disconnect();
    const connect = vi.spyOn(events, "connect");
    refreshSession.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    events.receive("disconnect", "io server disconnect");
    await vi.advanceTimersByTimeAsync(0);
    expect(connect).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);

    expect(connect).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it("не переподключается, если сессию обновить окончательно нельзя", async () => {
  vi.useFakeTimers();
  try {
    const { AuthRequestError } = await import("./auth");
    const subscribe = await load();
    subscribe(first, {});
    const events = socket();
    events.disconnect();
    const connect = vi.spyOn(events, "connect");
    refreshSession.mockRejectedValueOnce(new AuthRequestError(401));

    events.receive("disconnect", "io server disconnect");
    await vi.advanceTimersByTimeAsync(10_000);

    expect(connect).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});
