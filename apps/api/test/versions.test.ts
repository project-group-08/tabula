import { restoreDocument } from "@tabula/board-doc";
import { BOARD_DOCUMENT_MAX_BYTES } from "@tabula/contracts/common";
import { BoardVersionPageSchema } from "@tabula/contracts/http/versions";
import { BOARD_EVENTS_NAMESPACE } from "@tabula/contracts/ws";
import { afterEach, expect, it, vi } from "vitest";
import * as Y from "yjs";

import { BoardCluster } from "../src/modules/boards/sync/board-cluster.js";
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
} from "./board-sockets.js";

let app: Awaited<ReturnType<typeof setupBoardApp>> | undefined;

afterEach(async () => {
  closeSockets();
  await app?.close();
  app = undefined;
  vi.unstubAllEnvs();
});

function documentWith(text: string) {
  const document = new Y.Doc();
  document.getMap("apeiro:elements").set("sticky", text);
  return document;
}

function restore(versionId: string, cookie = sessionCookie) {
  return fetch(`${app!.url}/boards/${boardId}/versions/${versionId}/restore`, {
    method: "POST",
    headers: { Origin: appOrigin, Cookie: cookie },
  });
}

it("создаёт версию после первой правки и отдаёт её списком и снимком", async () => {
  const store = new InMemoryBoardDocumentStore();
  app = await setupBoardApp(mockDatabase(), store);
  const { document } = await joinBoard(app.origin);

  document.getMap("apeiro:elements").set("sticky", "Идея");
  await vi.waitFor(() => expect(store.versions).toHaveLength(1));

  const response = await fetch(`${app.url}/boards/${boardId}/versions`, {
    headers: { Cookie: sessionCookie },
  });
  const page = BoardVersionPageSchema.parse(await response.json());
  expect(page.nextCursor).toBeNull();
  expect(page.items).toEqual([
    expect.objectContaining({
      boardId,
      author: { id: ownerId, name: "Никита" },
    }),
  ]);

  const snapshot = await fetch(
    `${app.url}/boards/${boardId}/versions/${page.items[0]!.id}/snapshot`,
    { headers: { Cookie: sessionCookie } },
  );
  expect(snapshot.headers.get("content-type")).toBe("application/octet-stream");
  expect(snapshot.headers.get("cache-control")).toBe("no-store");
  const restored = new Y.Doc();
  Y.applyUpdate(restored, new Uint8Array(await snapshot.arrayBuffer()));
  expect(restored.getMap("apeiro:elements").get("sticky")).toBe("Идея");
});

it("помнит в версии всех, кто правил, от самого активного", async () => {
  const store = new InMemoryBoardDocumentStore();
  app = await setupBoardApp(mockDatabase(ownerId, "editor"), store);
  const owner = await joinBoard(app.origin);
  const guest = await joinBoard(app.origin, guestCookie);
  const elements = (document: Y.Doc) => document.getMap("apeiro:elements");

  // Первая правка на доске сразу даёт версию; следующая выйдет, когда все уйдут.
  elements(owner.document).set("sticky", "Идея");
  await vi.waitFor(() => expect(store.versions).toHaveLength(1));
  elements(guest.document).set("arrow", "→");
  await vi.waitFor(() => expect(store.journal).toHaveLength(2));
  elements(owner.document).set("text", "Заголовок");
  await vi.waitFor(() => expect(store.journal).toHaveLength(3));
  elements(owner.document).set("shape", "Круг");
  await vi.waitFor(() => expect(store.journal).toHaveLength(4));
  owner.socket.disconnect();
  guest.socket.disconnect();
  await vi.waitFor(() => expect(store.versions).toHaveLength(2));

  const response = await fetch(`${app.url}/boards/${boardId}/versions`, {
    headers: { Cookie: sessionCookie },
  });
  const [latest, first] = BoardVersionPageSchema.parse(
    await response.json(),
  ).items;
  expect(latest).toMatchObject({
    author: { id: ownerId, name: "Никита" },
    editors: [
      { id: ownerId, name: "Никита" },
      { id: guestId, name: "Катя" },
    ],
  });
  expect(first?.editors).toEqual([{ id: ownerId, name: "Никита" }]);
});

it("принимает ответ старого сервера без списка участников", () => {
  const page = BoardVersionPageSchema.parse({
    items: [
      {
        id: "7f8091a2-bc3d-4e4f-a051-6c7d8e9fa0b1",
        boardId,
        createdAt: "2026-12-07T09:00:00.000Z",
        author: { id: ownerId, name: "Никита" },
      },
    ],
    nextCursor: null,
  });

  expect(page.items[0]?.editors).toEqual([]);
});

it("листает версии страницами", async () => {
  const store = new InMemoryBoardDocumentStore();
  for (let index = 0; index < 52; index += 1) {
    await store.saveVersion(boardId, Y.encodeStateAsUpdate(new Y.Doc()), []);
  }
  app = await setupBoardApp(mockDatabase(), store);

  const first = BoardVersionPageSchema.parse(
    await (
      await fetch(`${app.url}/boards/${boardId}/versions`, {
        headers: { Cookie: sessionCookie },
      })
    ).json(),
  );
  const second = BoardVersionPageSchema.parse(
    await (
      await fetch(
        `${app.url}/boards/${boardId}/versions?cursor=${first.nextCursor}`,
        { headers: { Cookie: sessionCookie } },
      )
    ).json(),
  );

  expect(first.items).toHaveLength(50);
  expect(second.items).toHaveLength(2);
  expect(second.nextCursor).toBeNull();
});

it.each(["роль", "сессия"])(
  "отменяет восстановление, если за время ожидания отозвана %s",
  async (reason) => {
    const store = new InMemoryBoardDocumentStore();
    await store.saveVersion(
      boardId,
      Y.encodeStateAsUpdate(documentWith("Было")),
      [],
    );
    const db = mockDatabase(ownerId, "editor");
    app = await setupBoardApp(db, store);
    const { document, socket } = await joinBoard(app.origin);
    const load = store.loadVersion.bind(store);
    vi.spyOn(store, "loadVersion").mockImplementationOnce(async (...args) => {
      const version = await load(...args);
      if (reason === "роль") db.members.set(guestId, "viewer");
      else db.revokedSessions.add(BigInt(guestId));
      return version;
    });
    expect((await restore(store.versions[0]!.id, guestCookie)).status).toBe(
      reason === "роль" ? 403 : 401,
    );
    expect(store.journal).toHaveLength(0);
    expect(store.versions).toHaveLength(1);
    expect(document.getMap("apeiro:elements").size).toBe(0);
    expect(socket.connected).toBe(true);
  },
);

it("восстанавливает версию обычной правкой у всех участников", async () => {
  const store = new InMemoryBoardDocumentStore();
  await store.saveVersion(
    boardId,
    Y.encodeStateAsUpdate(documentWith("Было")),
    [{ userId: ownerId, edits: 1 }],
  );
  const old = store.versions[0]!;
  app = await setupBoardApp(mockDatabase(), store);
  const first = await joinBoard(app.origin);
  const second = await joinBoard(app.origin);
  const events = await connectSocket(
    app.origin,
    sessionCookie,
    BOARD_EVENTS_NAMESPACE,
  );
  await events.timeout(2000).emitWithAck("board:subscribe", { boardId });

  first.document.getMap("apeiro:elements").set("sticky", "Стало");
  first.document.getMap("apeiro:elements").set("extra", "Лишнее");
  await vi.waitFor(() =>
    expect(second.document.getMap("apeiro:elements").get("extra")).toBe(
      "Лишнее",
    ),
  );

  const restored = next<unknown>(events, "board:version-restored");
  const response = await restore(old.id);

  expect(response.status).toBe(204);
  await expect(restored).resolves.toEqual({
    boardId,
    versionId: old.id,
    versionCreatedAt: old.createdAt.toISOString(),
    restoredBy: { id: ownerId, name: "Никита" },
  });
  await vi.waitFor(() => {
    const elements = second.document.getMap("apeiro:elements");
    expect(elements.get("sticky")).toBe("Было");
    expect(elements.has("extra")).toBe(false);
  });
  // Состояние до восстановления тоже сохранено версией.
  const beforeRestore = new Y.Doc();
  Y.applyUpdate(beforeRestore, store.versions.at(-1)!.snapshot);
  expect(beforeRestore.getMap("apeiro:elements").get("sticky")).toBe("Стало");
});

it("восстанавливает версию, даже если доску в этот момент выгружают", async () => {
  // Склейка журнала при уходе последнего участника ждёт сигнала: комната ещё открыта,
  // но уже стоит в очереди на закрытие.
  let releaseCompaction!: () => void;
  const compactionBlocked = new Promise<void>((resolve) => {
    releaseCompaction = resolve;
  });
  let versionLoaded!: () => void;
  const restoreStarted = new Promise<void>((resolve) => {
    versionLoaded = resolve;
  });
  class ClosingRoomStore extends InMemoryBoardDocumentStore {
    override async compactJournal() {
      await super.compactJournal();
      await compactionBlocked;
    }

    override async loadVersion(boardId: string, versionId: string) {
      const version = await super.loadVersion(boardId, versionId);
      versionLoaded();
      return version;
    }
  }
  const store = new ClosingRoomStore();
  await store.saveVersion(
    boardId,
    Y.encodeStateAsUpdate(documentWith("Было")),
    [{ userId: ownerId, edits: 1 }],
  );
  const old = store.versions[0]!;
  app = await setupBoardApp(mockDatabase(), store);
  const { socket, document } = await joinBoard(app.origin);
  document.getMap("apeiro:elements").set("sticky", "Стало");
  await vi.waitFor(() => expect(store.journal).toHaveLength(1));
  socket.disconnect();
  await vi.waitFor(() => expect(store.compactions).toBe(1));

  const response = restore(old.id);
  await restoreStarted;
  // После загрузки версии до постановки в очередь закрываемой комнаты только микрозадачи.
  await new Promise((resolve) => setTimeout(resolve, 20));
  releaseCompaction();

  expect((await response).status).toBe(204);
  const { document: reopened } = await joinBoard(app.origin);
  expect(reopened.getMap("apeiro:elements").get("sticky")).toBe("Было");
});

it("не применяет восстановление повторно, если комната закрылась после его записи", async () => {
  class FailingCompactionStore extends InMemoryBoardDocumentStore {
    override compactJournal() {
      return Promise.reject(new Error("Склейка не удалась"));
    }
  }
  const store = new FailingCompactionStore();
  await store.saveVersion(
    boardId,
    Y.encodeStateAsUpdate(documentWith("Было")),
    [{ userId: ownerId, edits: 1 }],
  );
  const old = store.versions[0]!;
  app = await setupBoardApp(mockDatabase(), store);
  const { document } = await joinBoard(app.origin);
  document.getMap("apeiro:elements").set("sticky", "Стало");
  await vi.waitFor(() => expect(store.journal).toHaveLength(1));
  const room = await app.get(BoardRoomsService).open(boardId);
  room.journalLength = 1_000;

  // Склейка журнала выполняется после COMMIT. Повторять восстановление уже опасно.
  expect((await restore(old.id)).status).toBe(204);

  expect(store.journal).toHaveLength(2);
  expect(store.versions).toHaveLength(2);
  const { document: reopened } = await joinBoard(app.origin);
  expect(reopened.getMap("apeiro:elements").get("sticky")).toBe("Было");
});

it("восстанавливает версию, пока участники правят без пауз", async () => {
  const store = new BusyBoardDocumentStore();
  await store.saveVersion(
    boardId,
    Y.encodeStateAsUpdate(documentWith("Было")),
    [{ userId: ownerId, edits: 1 }],
  );
  const old = store.versions[0]!;
  app = await setupBoardApp(mockDatabase(), store);
  await joinBoard(app.origin);
  const room = await app.get(BoardRoomsService).open(boardId);
  store.room = room;
  store.edits = 1_000;
  room.document.getMap("apeiro:elements").set("sticky", "Стало");

  expect((await restore(old.id)).status).toBe(204);

  expect(store.edits).toBeGreaterThan(0);
  expect(room.document.getMap("apeiro:elements").get("sticky")).toBe("Было");
  store.edits = 0;
});

it("не даёт наблюдателю восстановить версию", async () => {
  const store = new InMemoryBoardDocumentStore();
  await store.saveVersion(boardId, Y.encodeStateAsUpdate(new Y.Doc()), []);
  app = await setupBoardApp(mockDatabase(ownerId, "viewer"), store);

  const response = await restore(store.versions[0]!.id, guestCookie);

  expect(response.status).toBe(403);
});

it("отвечает 404 на чужую версию", async () => {
  app = await setupBoardApp(mockDatabase());

  const response = await restore("11111111-2222-4333-8444-555555555555");

  expect(response.status).toBe(404);
});

it("помнит правки, если плановую версию уже сохранил другой инстанс", async () => {
  const store = new InMemoryBoardDocumentStore();
  const version = {
    author: null,
    editors: [],
    snapshot: Y.encodeStateAsUpdate(new Y.Doc()),
  };
  store.versions.push({
    ...version,
    id: crypto.randomUUID(),
    createdAt: new Date(Date.now() - 60 * 60 * 1000),
  });
  app = await setupBoardApp(mockDatabase(), store);
  const { socket, document } = await joinBoard(app.origin);
  store.versions.push({
    ...version,
    id: crypto.randomUUID(),
    createdAt: new Date(),
  });
  const saveVersion = vi.spyOn(store, "saveVersion");

  document.getMap("apeiro:elements").set("sticky", "Идея");
  await vi.waitFor(() => expect(saveVersion).toHaveBeenCalledTimes(1));
  await expect(saveVersion.mock.results[0]!.value).resolves.toBe(false);
  expect(store.versions).toHaveLength(2);
  socket.disconnect();

  await vi.waitFor(() => expect(store.versions).toHaveLength(3));
  expect(store.versions.at(-1)!.editors).toEqual([
    { userId: ownerId, edits: 1 },
  ]);
});

it("перед восстановлением сохраняет правки, сделанные до перезапуска сервера", async () => {
  const store = new InMemoryBoardDocumentStore();
  await store.saveVersion(
    boardId,
    Y.encodeStateAsUpdate(documentWith("Было")),
    [{ userId: ownerId, edits: 1 }],
  );
  const old = store.versions[0]!;
  const edited = new Y.Doc();
  Y.applyUpdate(edited, old.snapshot);
  const before = Y.encodeStateVector(edited);
  edited.getMap("apeiro:elements").set("sticky", "Стало");
  store.snapshot = old.snapshot;
  store.journal.push(Y.encodeStateAsUpdate(edited, before));
  app = await setupBoardApp(mockDatabase(), store);

  expect((await restore(old.id)).status).toBe(204);

  const beforeRestore = new Y.Doc();
  Y.applyUpdate(beforeRestore, store.versions[1]!.snapshot);
  expect(beforeRestore.getMap("apeiro:elements").get("sticky")).toBe("Стало");
});

it("не восстанавливает версию, после которой доска больше лимита", async () => {
  const store = new InMemoryBoardDocumentStore();
  await store.saveVersion(
    boardId,
    Y.encodeStateAsUpdate(documentWith("x".repeat(BOARD_DOCUMENT_MAX_BYTES))),
    [{ userId: ownerId, edits: 1 }],
  );
  store.snapshot = Y.encodeStateAsUpdate(documentWith("Стало"));
  app = await setupBoardApp(mockDatabase(), store);

  expect((await restore(store.versions[0]!.id)).status).toBe(409);

  const { state } = await store.load();
  const current = new Y.Doc();
  Y.applyUpdate(current, state!);
  expect(current.getMap("apeiro:elements").get("sticky")).toBe("Стало");
});

it("не восстанавливает версию, если доска выросла, пока сохранялась текущая", async () => {
  const store = new InMemoryBoardDocumentStore();
  await store.saveVersion(
    boardId,
    Y.encodeStateAsUpdate(
      documentWith("x".repeat(BOARD_DOCUMENT_MAX_BYTES - 1000)),
    ),
    [{ userId: ownerId, edits: 1 }],
  );
  store.snapshot = Y.encodeStateAsUpdate(documentWith("Стало"));
  app = await setupBoardApp(mockDatabase(), store);
  const owner = await joinBoard(app.origin);
  const applied = vi.spyOn(app.get(BoardRoomsService), "applyClientUpdate");
  const key = "k".repeat(5000);
  const saveVersion = store.saveVersion.bind(store);
  vi.spyOn(store, "saveVersion").mockImplementationOnce(async (...args) => {
    owner.document.getMap("apeiro:elements").set(key, "Добавили");
    await vi.waitFor(() => expect(applied).toHaveReturned());
    return saveVersion(...args);
  });

  expect((await restore(store.versions[0]!.id)).status).toBe(409);

  const { document } = await joinBoard(app.origin);
  const elements = document.getMap("apeiro:elements");
  expect(elements.get("sticky")).toBe("Стало");
  expect(elements.get(key)).toBe("Добавили");
});

it("восстанавливает версию, после которой доска ровно по лимиту, и повторно в той же комнате", async () => {
  const store = new InMemoryBoardDocumentStore();
  store.snapshot = Y.encodeStateAsUpdate(documentWith("Стало"));
  app = await setupBoardApp(mockDatabase(), store);
  await joinBoard(app.origin);
  const room = await app.get(BoardRoomsService).open(boardId);
  room.document.clientID = 1;
  const restoredSize = (snapshot: Uint8Array) => {
    const copy = new Y.Doc();
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(room.document));
    copy.clientID = room.document.clientID;
    restoreDocument(copy, snapshot, null);
    return Y.encodeStateAsUpdate(copy).byteLength;
  };

  for (const fill of ["x", "y"]) {
    const versionOf = (length: number) =>
      Y.encodeStateAsUpdate(documentWith(fill.repeat(length)));
    let length = BOARD_DOCUMENT_MAX_BYTES - restoredSize(versionOf(0));
    length -= restoredSize(versionOf(length)) - BOARD_DOCUMENT_MAX_BYTES;
    const snapshot = versionOf(length);
    expect(restoredSize(snapshot)).toBe(BOARD_DOCUMENT_MAX_BYTES);
    await store.saveVersion(boardId, snapshot, [{ userId: ownerId, edits: 1 }]);

    expect((await restore(store.versions.at(-1)!.id)).status).toBe(204);

    expect(room.document.getMap("apeiro:elements").get("sticky")).toBe(
      fill.repeat(length),
    );
    expect(Y.encodeStateAsUpdate(room.document).byteLength).toBe(
      BOARD_DOCUMENT_MAX_BYTES,
    );
  }
});

it("при уходе последнего участника сохраняет версию с правками, которых нет в последней версии", async () => {
  const store = new InMemoryBoardDocumentStore();
  await store.saveVersion(
    boardId,
    Y.encodeStateAsUpdate(documentWith("Было")),
    [],
  );
  const edited = new Y.Doc();
  Y.applyUpdate(edited, store.versions[0]!.snapshot);
  const before = Y.encodeStateVector(edited);
  edited.getMap("apeiro:elements").set("sticky", "Стало");
  store.snapshot = store.versions[0]!.snapshot;
  store.journal.push(Y.encodeStateAsUpdate(edited, before));
  app = await setupBoardApp(mockDatabase(ownerId, "viewer"), store);

  const { socket } = await joinBoard(app.origin, guestCookie);
  socket.disconnect();

  await vi.waitFor(() => expect(store.versions).toHaveLength(2));
  const last = new Y.Doc();
  Y.applyUpdate(last, store.versions[1]!.snapshot);
  expect(last.getMap("apeiro:elements").get("sticky")).toBe("Стало");
});

it("при уходе последнего участника дочитывает правки, которые записал другой инстанс", async () => {
  const store = new InMemoryBoardDocumentStore();
  await store.saveVersion(
    boardId,
    Y.encodeStateAsUpdate(documentWith("Было")),
    [],
  );
  store.snapshot = store.versions[0]!.snapshot;
  vi.spyOn(BoardCluster.prototype, "enabled", "get").mockReturnValue(true);
  app = await setupBoardApp(mockDatabase(ownerId, "viewer"), store);
  const { socket } = await joinBoard(app.origin, guestCookie);

  const edited = new Y.Doc();
  Y.applyUpdate(edited, store.snapshot);
  const before = Y.encodeStateVector(edited);
  edited.getMap("apeiro:elements").set("sticky", "Стало");
  store.journal.push(Y.encodeStateAsUpdate(edited, before));
  socket.disconnect();

  await vi.waitFor(() => expect(store.versions).toHaveLength(2));
  const last = new Y.Doc();
  Y.applyUpdate(last, store.versions[1]!.snapshot);
  expect(last.getMap("apeiro:elements").get("sticky")).toBe("Стало");
});

it("не сохраняет версию при уходе наблюдателя, если доска не менялась", async () => {
  const store = new InMemoryBoardDocumentStore();
  await store.saveVersion(
    boardId,
    Y.encodeStateAsUpdate(documentWith("Было")),
    [],
  );
  store.snapshot = store.versions[0]!.snapshot;
  app = await setupBoardApp(mockDatabase(ownerId, "viewer"), store);

  const { socket } = await joinBoard(app.origin, guestCookie);
  socket.disconnect();

  await vi.waitFor(() => expect(store.compactions).toBe(1));
  expect(store.versions).toHaveLength(1);
});
