import { BOARD_EVENTS_NAMESPACE, presenceColor } from "@tabula/contracts/ws";
import { Redis } from "ioredis";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
} from "y-protocols/awareness";
import * as Y from "yjs";

import { BoardAccessNotifier } from "../src/modules/boards/access/board-access.notifier.js";
import { BoardAccessPolicy } from "../src/modules/boards/access/board-access.policy.js";
import { BoardEventsService } from "../src/modules/boards/events/board-events.service.js";
import { BoardRoom } from "../src/modules/boards/sync/board-room.js";
import { BoardRoomsService } from "../src/modules/boards/sync/board-rooms.service.js";
import {
  InMemoryBoardDocumentStore,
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
  sync,
} from "./board-sockets.js";

// Два инстанса API в одном процессе с общим Redis и общей «базой». Нужен живой Redis
// по адресу из .env.example (docker compose up redis); без него тесты пропускаются.
const redisUrl = "redis://127.0.0.1:6379";
const redisAvailable = await probe(redisUrl);

async function probe(url: string) {
  const redis = new Redis(url, {
    lazyConnect: true,
    connectTimeout: 500,
    maxRetriesPerRequest: 0,
    retryStrategy: () => null,
  });
  try {
    await redis.connect();
    await redis.ping();
    return true;
  } catch {
    return false;
  } finally {
    redis.disconnect();
  }
}

type App = Awaited<ReturnType<typeof setupBoardApp>>;
let apps: App[] = [];

describe.skipIf(!redisAvailable)("несколько инстансов API", () => {
  const trackRooms = () => vi.spyOn(BoardRoom.prototype, "admit");
  let admitted: ReturnType<typeof trackRooms>;
  beforeEach(() => {
    admitted = trackRooms();
  });
  afterEach(async () => {
    vi.useRealTimers();
    closeSockets();
    try {
      // Последний выход ещё запрашивает соседние инстансы через Redis.
      await vi.waitUntil(
        () =>
          admitted.mock.contexts.every((room) => (room as BoardRoom).closed),
        { timeout: 3000 },
      );
    } finally {
      await Promise.all(apps.map((app) => app.close()));
    }
    apps = [];
    vi.unstubAllEnvs();
  });

  async function startTwo() {
    const store = new InMemoryBoardDocumentStore();
    apps = [
      await setupBoardApp(mockDatabase(ownerId, "editor"), store, redisUrl),
      await setupBoardApp(mockDatabase(ownerId, "editor"), store, redisUrl),
    ];
    return { first: apps[0]!, second: apps[1]!, store };
  }

  it("после паузы доставляет восстановление с другого инстанса перед переподпиской", async () => {
    const { first, second } = await startTwo();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const socket = await connectSocket(
      second.origin,
      guestCookie,
      BOARD_EVENTS_NAMESPACE,
    );
    await socket.timeout(2000).emitWithAck("board:subscribe", { boardId });
    const local = second.get(BoardEventsService);
    local.markConnections(boardId, "check");
    local.pauseDelivery(boardId, "check");
    local.clearMark("check");
    const message = {
      boardId,
      versionId: crypto.randomUUID(),
      versionCreatedAt: new Date().toISOString(),
      restoredBy: { id: ownerId, name: "Никита" },
    };
    const received = vi.fn<() => void>();
    socket.on("board:version-restored", received);
    const remote = first.get(BoardEventsService);
    remote.versionRestored(message);
    const barrier = next(socket, "access:changed");
    await remote.notifyAccessChanged(boardId, guestId, "editor");
    await barrier;
    expect(received).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(30_000);
    await vi.waitFor(() => expect(received).toHaveBeenCalledWith(message));
    expect(received).toHaveBeenCalledTimes(1);
  });

  it("перепроверяет доступ локально при потере резервных команд адаптера", async () => {
    const { first, second } = await startTwo();
    const { socket } = await joinBoard(second.origin, guestCookie);
    const events = await connectSocket(
      second.origin,
      guestCookie,
      BOARD_EVENTS_NAMESPACE,
    );
    await events.timeout(2000).emitWithAck("board:subscribe", { boardId });
    vi.spyOn(second.get(BoardAccessPolicy), "resolve").mockResolvedValue({
      role: null,
      permanentRole: null,
    });
    const remote = first.get(BoardEventsService);
    const documents = first.get(BoardRoomsService);
    vi.spyOn(remote, "refreshAccess").mockRejectedValue(new Error("Redis"));
    vi.spyOn(documents, "refreshAccess").mockRejectedValue(new Error("Redis"));
    vi.spyOn(remote, "pauseDelivery").mockImplementation(() => {});
    vi.spyOn(documents, "disconnectUnverified").mockImplementation(() => {});
    const changed = vi.fn<() => void>();
    events.on("access:changed", changed);
    await expect(
      first.get(BoardAccessNotifier).refresh("board", boardId),
    ).rejects.toThrow("Не удалось обновить подключения");
    await vi.waitFor(() => {
      expect(socket.connected).toBe(false);
      expect(changed).toHaveBeenCalledWith({ boardId, role: null });
    });
  });

  it("доставляет восстановление без Redis Pub/Sub", async () => {
    const reads = vi.spyOn(Redis.prototype, "xread");
    const { first, second } = await startTwo();
    const socket = await connectSocket(
      second.origin,
      guestCookie,
      BOARD_EVENTS_NAMESPACE,
    );
    await socket.timeout(2000).emitWithAck("board:subscribe", { boardId });
    const received = vi.fn<() => void>();
    socket.on("board:version-restored", received);
    vi.spyOn(Redis.prototype, "publish").mockResolvedValue(0);
    const readers = reads.mock.contexts.filter((_, index) =>
      reads.mock.calls[index]?.includes("tabula:board-control"),
    );
    expect(readers).toHaveLength(2);
    (readers[1] as Redis).disconnect(true);
    const message = {
      boardId,
      versionId: crypto.randomUUID(),
      versionCreatedAt: new Date().toISOString(),
      restoredBy: { id: ownerId, name: "Никита" },
    };
    first.get(BoardEventsService).versionRestored(message);
    await vi.waitFor(() => expect(received).toHaveBeenCalledWith(message));
  });

  it("доносит правку до участника на другом инстансе и до нового участника там", async () => {
    const { first, second } = await startTwo();
    const left = await joinBoard(first.origin);
    const right = await joinBoard(second.origin, guestCookie);

    left.document.getMap("apeiro:elements").set("sticky", "Идея");
    await vi.waitFor(() =>
      expect(right.document.getMap("apeiro:elements").get("sticky")).toBe(
        "Идея",
      ),
    );

    // Новый участник получает состояние из памяти второго инстанса.
    const late = await joinBoard(second.origin);
    expect(late.document.getMap("apeiro:elements").get("sticky")).toBe("Идея");
  });

  it("показывает присутствие с другого инстанса", async () => {
    const { first, second } = await startTwo();
    const left = await joinBoard(first.origin);
    const right = await joinBoard(second.origin, guestCookie);
    const own = new Awareness(left.document);
    own.setLocalState({ "apeiro:board": { cursor: { x: 1, y: 2 } } });

    const received = next<Uint8Array>(right.socket, "apeiro:awareness");
    left.socket.emit(
      "apeiro:awareness",
      encodeAwarenessUpdate(own, [left.document.clientID]),
    );
    const peers = new Awareness(right.document);
    applyAwarenessUpdate(peers, new Uint8Array(await received), "remote");

    expect(peers.getStates().get(left.document.clientID)).toEqual({
      "apeiro:board": {
        cursor: { x: 1, y: 2 },
        user: {
          id: String(ownerId),
          name: "Никита",
          color: presenceColor(ownerId),
          role: "owner",
        },
      },
    });
  });

  it("при сбое пересчёта сообщает причину до отключения на другом инстансе", async () => {
    const { first, second } = await startTwo();
    const { socket } = await joinBoard(second.origin, guestCookie);
    const reason = vi.fn<(message: string) => void>();
    socket.on("apeiro:error", reason);
    const closed = next(socket, "disconnect");
    vi.spyOn(first.get(BoardRoomsService), "refreshAccess").mockRejectedValue(
      new Error("Redis"),
    );
    await expect(
      first.get(BoardAccessNotifier).refresh("board", boardId),
    ).rejects.toThrow("Не удалось обновить подключения");
    await expect(closed).resolves.toBe("io server disconnect");
    expect(reason).toHaveBeenCalledWith("Не удалось проверить доступ к доске");
  });

  it("отключает участника на другом инстансе при отзыве доступа", async () => {
    const { first, second } = await startTwo();
    const right = await joinBoard(second.origin, guestCookie);
    const events = await connectSocket(
      second.origin,
      guestCookie,
      BOARD_EVENTS_NAMESPACE,
    );
    await events.timeout(2000).emitWithAck("board:subscribe", { boardId });

    const closed = next<string>(right.socket, "apeiro:error");
    const changed = next<unknown>(events, "access:changed");
    await first.get(BoardAccessNotifier).accessChanged(boardId, guestId, null);

    await expect(closed).resolves.toBe("Доступ к доске закрыт");
    await expect(changed).resolves.toEqual({ boardId, role: null });
  });

  it("сообщает о переименовании подписчикам другого инстанса", async () => {
    const { first, second } = await startTwo();
    const events = await connectSocket(
      second.origin,
      sessionCookie,
      BOARD_EVENTS_NAMESPACE,
    );
    await events.timeout(2000).emitWithAck("board:subscribe", { boardId });

    const changed = next<unknown>(events, "board:meta-changed");
    await fetch(`${first.url}/boards/${boardId}`, {
      method: "PATCH",
      headers: {
        Origin: "https://tabula.example.test",
        Cookie: sessionCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ title: "Ретро" }),
    });

    await expect(changed).resolves.toEqual({ boardId, title: "Ретро" });
  });

  it("не теряет правку, если пересылка между инстансами не дошла", async () => {
    const { first, second, store } = await startTwo();
    const right = await joinBoard(second.origin, guestCookie);
    // Правка попала в базу в обход второго инстанса: так выглядит потерянное сообщение.
    const lost = new Y.Doc();
    Y.applyUpdate(lost, Y.encodeStateAsUpdate(right.document));
    lost.getMap("apeiro:elements").set("sticky", "Из базы");
    await store.appendUpdate(
      boardId,
      Y.encodeStateAsUpdate(lost, Y.encodeStateVector(right.document)),
    );

    const late = await joinBoard(second.origin);

    expect(late.document.getMap("apeiro:elements").get("sticky")).toBe(
      "Из базы",
    );
    await vi.waitFor(() =>
      expect(right.document.getMap("apeiro:elements").get("sticky")).toBe(
        "Из базы",
      ),
    );
    expect(first).toBeDefined();
  });

  it("сохраняет в версии редактора, который ушёл с другого инстанса раньше наблюдателя", async () => {
    const store = new InMemoryBoardDocumentStore();
    await store.saveVersion(boardId, Y.encodeStateAsUpdate(new Y.Doc()), []);
    apps = [
      await setupBoardApp(mockDatabase(ownerId, "viewer"), store, redisUrl),
      await setupBoardApp(mockDatabase(ownerId, "viewer"), store, redisUrl),
    ];
    const [first, second] = apps;
    const returned = vi.spyOn(BoardRoom.prototype, "returnEdits");
    const editor = await joinBoard(first!.origin);
    const viewer = await joinBoard(second!.origin, guestCookie);

    editor.document.getMap("apeiro:elements").set("sticky", "Идея");
    await vi.waitFor(() =>
      expect(viewer.document.getMap("apeiro:elements").get("sticky")).toBe(
        "Идея",
      ),
    );
    editor.socket.disconnect();
    await vi.waitFor(() => expect(returned).toHaveBeenCalledOnce());
    viewer.socket.disconnect();

    await vi.waitFor(() => expect(store.versions).toHaveLength(2));
    expect(store.versions[1]!.editors).toEqual([{ userId: ownerId, edits: 1 }]);
  });

  it("учитывает правку ушедшего редактора один раз, когда доску по очереди закрывают три инстанса", async () => {
    const store = new InMemoryBoardDocumentStore();
    await store.saveVersion(boardId, Y.encodeStateAsUpdate(new Y.Doc()), []);
    apps = [
      await setupBoardApp(mockDatabase(ownerId, "viewer"), store, redisUrl),
      await setupBoardApp(mockDatabase(ownerId, "viewer"), store, redisUrl),
      await setupBoardApp(mockDatabase(ownerId, "viewer"), store, redisUrl),
    ];
    const [first, second, third] = apps;
    const returned = vi.spyOn(BoardRoom.prototype, "returnEdits");
    const editor = await joinBoard(first!.origin);
    const viewers = [
      await joinBoard(second!.origin, guestCookie),
      await joinBoard(third!.origin, guestCookie),
    ];

    editor.document.getMap("apeiro:elements").set("sticky", "Идея");
    for (const viewer of viewers) {
      await vi.waitFor(() =>
        expect(viewer.document.getMap("apeiro:elements").get("sticky")).toBe(
          "Идея",
        ),
      );
    }
    editor.socket.disconnect();
    await vi.waitFor(() => expect(returned).toHaveBeenCalled());
    viewers[0]!.socket.disconnect();
    await vi.waitFor(() => expect(store.compactions).toBe(2));
    await vi.waitFor(() =>
      expect(
        returned.mock.contexts.some((room) => !(room as BoardRoom).closed),
      ).toBe(true),
    );
    viewers[1]!.socket.disconnect();

    await vi.waitFor(() => expect(store.versions).toHaveLength(2));
    expect(store.versions[1]!.editors).toEqual([{ userId: ownerId, edits: 1 }]);
  });

  it("пускает наблюдателя с правкой, которая есть в базе, но не дошла до инстанса", async () => {
    const store = new InMemoryBoardDocumentStore();
    apps = [
      await setupBoardApp(mockDatabase(ownerId, "viewer"), store, redisUrl),
      await setupBoardApp(mockDatabase(ownerId, "viewer"), store, redisUrl),
    ];
    const [, second] = apps;
    const owner = await joinBoard(second!.origin);
    const lost = new Y.Doc();
    Y.applyUpdate(lost, Y.encodeStateAsUpdate(owner.document));
    lost.getMap("apeiro:elements").set("sticky", "Из базы");
    await store.appendUpdate(
      boardId,
      Y.encodeStateAsUpdate(lost, Y.encodeStateVector(owner.document)),
    );

    const viewer = new Y.Doc();
    Y.applyUpdate(viewer, (await store.load()).state!);
    const socket = await connectSocket(second!.origin, guestCookie);

    await expect(sync(socket, viewer)).resolves.toMatchObject({ ok: true });
  });
});
