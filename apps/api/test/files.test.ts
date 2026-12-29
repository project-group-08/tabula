import { randomUUID } from "node:crypto";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";

import {
  BOARD_DOCUMENT_MAX_BYTES,
  FILE_MAX_SIZE,
} from "@tabula/contracts/common";
import { BoardSchema } from "@tabula/contracts/http/boards";
import { BoardFileSchema } from "@tabula/contracts/http/files";
import { afterEach, expect, it, vi } from "vitest";
import * as Y from "yjs";

import { AssetsService } from "../src/modules/files/assets.service.js";
import { FileStorage } from "../src/modules/files/file-storage.js";
import {
  appOrigin,
  boardId,
  guestCookie,
  guestId,
  InMemoryBoardDocumentStore,
  mockDatabase,
  ownerId,
  sessionCookie,
  setupBoardApp,
  workspaceId,
} from "./board-app.js";

let app: Awaited<ReturnType<typeof setupBoardApp>> | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
  vi.unstubAllEnvs();
});

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// Начало MP3 с тегом ID3.
const mp3 = new Uint8Array([0x49, 0x44, 0x33, 0x04, 0x00, 0x00, 0x00, 0x00]);

function upload(
  url: string,
  body: Uint8Array | string,
  type: string,
  name = "file",
) {
  const form = new FormData();
  form.append("file", new Blob([body], { type }), name);
  return fetch(`${url}/boards/${boardId}/files`, {
    method: "POST",
    headers: { Origin: appOrigin, Cookie: sessionCookie },
    body: form,
  });
}

it("сохраняет картинку и отдаёт её с безопасными заголовками", async () => {
  app = await setupBoardApp(mockDatabase());

  const created = await upload(app.url, png, "image/png");

  expect(created.status).toBe(201);
  const file = BoardFileSchema.parse(await created.json());
  expect(file).toMatchObject({
    boardId,
    kind: "image",
    mime: "image/png",
    size: png.byteLength,
  });

  const response = await fetch(`${app.url.replace(/\/api$/, "")}${file.url}`, {
    headers: { Cookie: sessionCookie },
  });

  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("image/png");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  expect(response.headers.get("cache-control")).toBe("private, no-cache");
  expect(response.headers.get("etag")).toBe(`"${file.id}"`);
  expect(response.headers.get("accept-ranges")).toBe("bytes");
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(png);

  const revalidate = (cookie: string) =>
    fetch(`${app!.url.replace(/\/api$/, "")}${file.url}`, {
      headers: { Cookie: cookie, "If-None-Match": `"${file.id}"` },
    });
  const unchanged = await revalidate(sessionCookie);
  expect(unchanged.status).toBe(304);
  expect(await unchanged.text()).toBe("");
  expect((await revalidate(guestCookie)).status).toBe(404);
});

// Плеер перематывает, запрашивая часть файла: без ответа 206 Chrome начинает аудио сначала.
it("отдаёт часть файла по заголовку Range", async () => {
  app = await setupBoardApp(mockDatabase());
  const file = BoardFileSchema.parse(
    await (await upload(app.url, mp3, "audio/mpeg")).json(),
  );
  const read = (range: string) =>
    fetch(`${app?.url.replace(/\/api$/, "")}${file.url}`, {
      headers: { Cookie: sessionCookie, Range: range },
    });

  const middle = await read("bytes=2-5");
  expect(middle.status).toBe(206);
  expect(middle.headers.get("content-range")).toBe(`bytes 2-5/${mp3.length}`);
  expect(middle.headers.get("content-length")).toBe("4");
  expect(middle.headers.get("content-type")).toBe("audio/mpeg");
  expect(new Uint8Array(await middle.arrayBuffer())).toEqual(mp3.slice(2, 6));

  const tail = await read("bytes=-3");
  expect(tail.status).toBe(206);
  expect(new Uint8Array(await tail.arrayBuffer())).toEqual(mp3.slice(-3));

  const whole = await read("bytes=0-1,4-5");
  expect(whole.status).toBe(200);
  expect(new Uint8Array(await whole.arrayBuffer())).toEqual(mp3);
});

it("отвечает 416 на часть за концом файла и не кэширует ответ", async () => {
  app = await setupBoardApp(mockDatabase());
  const file = BoardFileSchema.parse(
    await (await upload(app.url, mp3, "audio/mpeg")).json(),
  );

  const response = await fetch(`${app.url.replace(/\/api$/, "")}${file.url}`, {
    headers: { Cookie: sessionCookie, Range: `bytes=${mp3.length}-` },
  });

  expect(response.status).toBe(416);
  expect(response.headers.get("content-range")).toBe(`bytes */${mp3.length}`);
  expect(response.headers.get("cache-control") ?? "").not.toContain(
    "immutable",
  );
});

it("отвечает 304 на совпавший ETag раньше, чем смотрит Range", async () => {
  app = await setupBoardApp(mockDatabase());
  const file = BoardFileSchema.parse(
    await (await upload(app.url, mp3, "audio/mpeg")).json(),
  );
  const status = async (ifNoneMatch: string, range?: string) => {
    const response = await fetch(
      `${app!.url.replace(/\/api$/, "")}${file.url}`,
      {
        headers: {
          Cookie: sessionCookie,
          "If-None-Match": ifNoneMatch,
          ...(range ? { Range: range } : {}),
        },
      },
    );
    await response.arrayBuffer();
    return response.status;
  };

  expect(await status(`"${file.id}"`, `bytes=${mp3.length}-`)).toBe(304);
  expect(await status(`W/"${file.id}"`)).toBe(304);
  expect(await status(`"other", "${file.id}"`)).toBe(304);
  expect(await status("*")).toBe(304);
  expect(await status('"other"')).toBe(200);
});

it("сохраняет имя файла в UTF-8 без пути и по длине колонки", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);

  const plain = await upload(app.url, png, "image/png", "Схема доски.png");
  const dirty = await upload(
    app.url,
    png,
    "image/png",
    "..\\папка\\заметка.png",
  );
  const long = await upload(
    app.url,
    png,
    "image/png",
    `${"я".repeat(300)}.png`,
  );

  expect(await plain.json()).toMatchObject({ name: "Схема доски.png" });
  expect(await dirty.json()).toMatchObject({ name: "заметка.png" });
  expect(await long.json()).toMatchObject({ name: "я".repeat(255) });
});

it("помечает загрузку failed, если хранилище не записало файл", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  vi.spyOn(app.get(FileStorage), "put").mockImplementationOnce(
    async (_key, source) => {
      source.destroy();
      throw new Error("Хранилище недоступно");
    },
  );

  const response = await upload(app.url, png, "image/png");

  expect(response.status).toBe(500);
  expect([...database.assets.values()].map(({ status }) => status)).toEqual([
    "failed",
  ]);
});

it("не делает файл готовым, если доску удалили во время загрузки", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const create = database.asset.create.getMockImplementation()!;
  database.asset.create.mockImplementationOnce(async (query) => {
    const record = await create(query);
    database.assets.set(record.id, {
      ...database.assets.get(record.id)!,
      board_id: null,
      status: "deleting",
      deleted_at: new Date(),
    });
    return record;
  });

  const response = await upload(app.url, png, "image/png");

  expect(response.status).toBe(404);
  expect([...database.assets.values()]).toMatchObject([{ status: "deleted" }]);
  expect(await readdir(join(app.storageDir, "boards", boardId))).toEqual([]);
});

it("не делает файл готовым, если доску перенесли в корзину во время загрузки", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const create = database.asset.create.getMockImplementation()!;
  database.asset.create.mockImplementationOnce(async (query) => {
    const record = await create(query);
    database.boards.set(boardId, {
      ...database.boards.get(boardId)!,
      deleted_at: new Date(),
      deleted_by: ownerId,
    });
    return record;
  });

  const response = await upload(app.url, png, "image/png");

  expect(response.status).toBe(404);
  expect([...database.assets.values()]).toMatchObject([{ status: "deleted" }]);
  expect(await readdir(join(app.storageDir, "boards", boardId))).toEqual([]);
});

it("не привязывает файл к доске с тем же id в другом пространстве", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const create = database.asset.create.getMockImplementation()!;
  database.asset.create.mockImplementationOnce(async (query) => {
    const record = await create(query);
    database.boards.set(boardId, {
      ...database.boards.get(boardId)!,
      workspace_id: crypto.randomUUID(),
    });
    return record;
  });

  const response = await upload(app.url, png, "image/png");

  expect(response.status).toBe(404);
  expect([...database.assets.values()]).toMatchObject([{ status: "deleted" }]);
  expect(await readdir(join(app.storageDir, "boards", boardId))).toEqual([]);
});

it("не делает файл готовым, если автор потерял право правки во время загрузки", async () => {
  const database = mockDatabase(guestId, "editor");
  app = await setupBoardApp(database);
  const create = database.asset.create.getMockImplementation()!;
  database.asset.create.mockImplementationOnce(async (query) => {
    const record = await create(query);
    database.members.set(guestId, "viewer");
    return record;
  });

  const response = await upload(app.url, png, "image/png");

  expect(response.status).toBe(403);
  expect([...database.assets.values()]).toMatchObject([{ status: "deleted" }]);
  expect(await readdir(join(app.storageDir, "boards", boardId))).toEqual([]);
});

it("удаление пространства убирает файлы его досок из хранилища", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const created = BoardFileSchema.parse(
    await (await upload(app.url, png, "image/png")).json(),
  );

  const response = await fetch(`${app.url}/workspaces/${workspaceId}`, {
    method: "DELETE",
    headers: { Origin: appOrigin, Cookie: sessionCookie },
  });

  expect(response.status).toBe(204);
  expect(database.boards.size).toBe(0);
  expect(database.assets.get(created.id)).toMatchObject({
    board_id: null,
    status: "deleting",
  });

  await app.get(AssetsService).sweep();

  expect(database.assets.get(created.id)).toMatchObject({ status: "deleted" });
  expect(await readdir(join(app.storageDir, "boards", boardId))).toEqual([]);
});

it.each([
  ["пространства", `/workspaces/${workspaceId}`],
  ["доски навсегда", `/boards/${boardId}/permanent`],
])(
  "удаление %s оставляет незаконченную загрузку дочистке брошенных",
  async (_, path) => {
    const database = mockDatabase();
    app = await setupBoardApp(database);
    const created = BoardFileSchema.parse(
      await (await upload(app.url, png, "image/png")).json(),
    );
    database.assets.set("uploading", {
      ...database.assets.get(created.id)!,
      id: "uploading",
      path: `boards/${boardId}/uploading`,
      status: "pending",
      created_at: new Date(),
    });
    database.boards.set(boardId, {
      ...database.boards.get(boardId)!,
      deleted_at: new Date(),
      deleted_by: ownerId,
    });

    const response = await fetch(`${app.url}${path}`, {
      method: "DELETE",
      headers: { Origin: appOrigin, Cookie: sessionCookie },
    });
    await app.get(AssetsService).sweep();

    expect(response.status).toBe(204);
    expect(database.assets.get(created.id)).toMatchObject({
      status: "deleted",
    });
    expect(database.assets.get("uploading")).toMatchObject({
      board_id: null,
      status: "pending",
    });
  },
);

it("дочищает брошенные загрузки и повторяет удаление после сбоя хранилища", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const created = BoardFileSchema.parse(
    await (await upload(app.url, png, "image/png")).json(),
  );
  const fresh = { ...database.assets.get(created.id)! };
  database.assets.set("stale", {
    ...fresh,
    id: "stale",
    path: "boards/stale",
    status: "pending",
  });
  database.assets.set("fresh", {
    ...fresh,
    id: "fresh",
    path: "boards/fresh",
    status: "pending",
    created_at: new Date(),
  });
  database.assets.set(created.id, { ...fresh, status: "deleting" });
  const storage = app.get(FileStorage);
  const remove = storage.remove.bind(storage);
  vi.spyOn(storage, "remove")
    .mockRejectedValueOnce(new Error("Хранилище недоступно"))
    .mockImplementation(remove);

  await app.get(AssetsService).sweep();
  expect(
    [...database.assets.values()].map(({ id, status }) => [id, status]),
  ).toEqual([
    [created.id, "deleting"],
    ["stale", "deleted"],
    ["fresh", "pending"],
  ]);

  await app.get(AssetsService).sweep();
  expect(database.assets.get(created.id)).toMatchObject({ status: "deleted" });
  expect(await readdir(join(app.storageDir, "boards", boardId))).toEqual([]);
});

it("дочистка не удаляет файл загрузки, которая успела стать готовой", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const created = BoardFileSchema.parse(
    await (await upload(app.url, png, "image/png")).json(),
  );
  database.assets.set(created.id, {
    ...database.assets.get(created.id)!,
    status: "pending",
  });
  const storage = app.get(FileStorage);
  const remove = storage.remove.bind(storage);
  let finalized = false;
  vi.spyOn(storage, "remove").mockImplementation(async (key) => {
    finalized = await database.asset
      .update({
        where: { id: created.id, status: "pending", deleted_at: null },
        data: { status: "ready" },
      })
      .then(
        () => true,
        () => false,
      );
    return remove(key);
  });

  await app.get(AssetsService).sweep();

  expect(finalized).toBe(false);
  expect(database.assets.get(created.id)).toMatchObject({ status: "deleted" });
});

it("сбой удаления старых файлов не мешает дочистить остальные", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const created = BoardFileSchema.parse(
    await (await upload(app.url, png, "image/png")).json(),
  );
  const template = database.assets.get(created.id)!;
  for (let index = 0; index < 100; index += 1) {
    const id = `0-${String(index).padStart(3, "0")}`;
    database.assets.set(id, {
      ...template,
      id,
      path: `boards/broken/${id}`,
      status: "deleting",
      created_at: new Date("2026-12-01T00:00:00.000Z"),
    });
  }
  database.assets.set(created.id, { ...template, status: "deleting" });
  const storage = app.get(FileStorage);
  const remove = storage.remove.bind(storage);
  vi.spyOn(storage, "remove").mockImplementation((key) =>
    key.startsWith("boards/broken/")
      ? Promise.reject(new Error("Нет прав на папку"))
      : remove(key),
  );

  await app.get(AssetsService).sweep();

  expect(database.assets.get(created.id)).toMatchObject({ status: "deleted" });
  expect(await readdir(join(app.storageDir, "boards", boardId))).toEqual([]);
});

it("определяет аудио по типу файла", async () => {
  app = await setupBoardApp(mockDatabase());

  const created = await upload(app.url, mp3, "audio/mpeg");

  expect(await created.json()).toMatchObject({ kind: "audio" });
});

it("отклоняет файл, содержимое которого не совпадает с типом", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);

  const html = await upload(app.url, "<html><script>", "image/png");
  const imageAsAudio = await upload(app.url, png, "audio/mpeg");

  expect(html.status).toBe(415);
  expect(imageAsAudio.status).toBe(415);
  expect(database.asset.create).not.toHaveBeenCalled();
  expect(await readdir(app.storageDir)).toEqual([]);
});

it("ограничивает частоту загрузок одного пользователя", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const url = app.url;

  const statuses = [];
  for (let index = 0; index < 31; index += 1) {
    statuses.push((await upload(url, png, "image/png")).status);
  }

  expect(statuses.slice(0, 30).every((status) => status === 201)).toBe(true);
  expect(statuses[30]).toBe(429);
  expect(database.asset.create).toHaveBeenCalledTimes(30);
});

it("отклоняет SVG и ничего не сохраняет", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);

  const response = await upload(app.url, "<svg/>", "image/svg+xml");

  expect(response.status).toBe(415);
  expect(database.asset.create).not.toHaveBeenCalled();
  expect(await readdir(app.storageDir)).toEqual([]);
});

it("меряет картинку её лимитом, хотя общий потолок выше", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);

  const response = await upload(
    app.url,
    new Uint8Array(FILE_MAX_SIZE.image + 1),
    "image/png",
  );

  expect(response.status).toBe(413);
  expect(database.asset.create).not.toHaveBeenCalled();
});

it("не даёт наблюдателю загружать файлы", async () => {
  const database = mockDatabase(guestId, "viewer");
  app = await setupBoardApp(database);

  const response = await upload(app.url, png, "image/png");

  expect(response.status).toBe(403);
  expect(database.asset.create).not.toHaveBeenCalled();
});

it("отклоняет загрузку со стороннего Origin", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const form = new FormData();
  form.append("file", new Blob([png], { type: "image/png" }), "file");

  const response = await fetch(`${app.url}/boards/${boardId}/files`, {
    method: "POST",
    headers: { Origin: "https://other.example.test", Cookie: sessionCookie },
    body: form,
  });

  expect(response.status).toBe(403);
  expect(database.asset.create).not.toHaveBeenCalled();
});

it("отвечает 404 на файл, которого нет на этой доске", async () => {
  app = await setupBoardApp(mockDatabase());

  const response = await fetch(
    `${app.url}/boards/${boardId}/files/9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d`,
    { headers: { Cookie: sessionCookie } },
  );

  expect(response.status).toBe(404);
});

function snapshotWithMedia(...sources: string[]) {
  const document = new Y.Doc();
  for (const [index, source] of sources.entries()) {
    const element = new Y.Map<unknown>([["media", { source, name: "file" }]]);
    document.getMap("apeiro:elements").set(String(index), element);
  }
  return Y.encodeStateAsUpdate(document);
}

function copiedSources(snapshot: Uint8Array) {
  const document = new Y.Doc();
  Y.applyUpdate(document, snapshot);
  const elements =
    document.getMap<Y.Map<{ source: string }>>("apeiro:elements");
  return [...elements.keys()]
    .sort()
    .map((key) => elements.get(key)?.get("media")?.source);
}

async function setupCopy() {
  const database = mockDatabase();
  const store = new InMemoryBoardDocumentStore();
  const current = await setupBoardApp(database, store);
  app = current;
  const image = BoardFileSchema.parse(
    await (await upload(current.url, png, "image/png")).json(),
  );
  const send = (path: string, method: string, body?: unknown) =>
    fetch(`${current.url}${path}`, {
      method,
      headers: {
        Origin: appOrigin,
        Cookie: sessionCookie,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const copy = (id: string) => send(`/boards/${boardId}/copy`, "POST", { id });
  return { app: current, database, store, image, send, copy };
}

it("копия доски получает свои файлы и переживает удаление исходной", async () => {
  const { app, database, store, image, send, copy } = await setupCopy();
  const audio = BoardFileSchema.parse(
    await (await upload(app.url, mp3, "audio/mpeg")).json(),
  );
  const external = "https://example.test/a.png";
  const malformed = `/api/boards/${boardId}/files/${"-".repeat(36)}`;
  store.snapshot = snapshotWithMedia(
    image.url,
    image.url,
    audio.url,
    external,
    malformed,
  );
  const id = randomUUID();

  const response = await copy(id);
  const repeated = await copy(id);

  expect(BoardSchema.parse(await response.json()).id).toBe(id);
  expect(repeated.status).toBe(201);
  expect(database.assets.size).toBe(4);
  const sources = copiedSources(database.boards.get(id)!.snapshot!);
  expect(sources[0]).toMatch(new RegExp(`^/api/boards/${id}/files/`));
  expect(sources[1]).toBe(sources[0]);
  expect(sources[2]).toMatch(new RegExp(`^/api/boards/${id}/files/`));
  expect(sources.slice(3)).toEqual([external, malformed]);

  expect((await send(`/boards/${boardId}`, "DELETE")).status).toBe(204);
  expect((await send(`/boards/${boardId}/permanent`, "DELETE")).status).toBe(
    204,
  );
  await app.get(AssetsService).sweep();

  for (const [source, content] of [
    [sources[0], png],
    [sources[2], mp3],
  ] as const) {
    const file = await fetch(`${app.origin}${source}`, {
      headers: { Cookie: sessionCookie },
    });
    expect(file.status).toBe(200);
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(content);
  }
});

it.each([
  ["копирует файл другой доски, если она доступна", workspaceId, true],
  ["не копирует файл чужой доски", randomUUID(), false],
])("%s", async (_, otherWorkspaceId, copied) => {
  const { database, store, image, copy } = await setupCopy();
  const otherId = randomUUID();
  database.boards.set(otherId, {
    ...database.boards.get(boardId)!,
    id: otherId,
    workspace_id: otherWorkspaceId,
    created_by: guestId,
  });
  database.assets.set(image.id, {
    ...database.assets.get(image.id)!,
    board_id: otherId,
  });
  const source = `/api/boards/${otherId}/files/${image.id}`;
  store.snapshot = snapshotWithMedia(source);
  const id = randomUUID();

  expect((await copy(id)).status).toBe(201);

  const [result] = copiedSources(database.boards.get(id)!.snapshot!);
  expect(result?.startsWith(`/api/boards/${id}/`)).toBe(copied);
  expect(database.assets.size).toBe(copied ? 2 : 1);
});

it("копирует файл, даже если первой идёт ссылка на него с чужим id доски", async () => {
  const { database, store, image, copy } = await setupCopy();
  const wrong = `/api/boards/${randomUUID()}/files/${image.id}`;
  store.snapshot = snapshotWithMedia(wrong, image.url);
  const id = randomUUID();

  expect((await copy(id)).status).toBe(201);

  const sources = copiedSources(database.boards.get(id)!.snapshot!);
  expect(sources[0]).toBe(wrong);
  expect(sources[1]).toMatch(new RegExp(`^/api/boards/${id}/files/`));
});

it("копирует файл по ссылке с query или fragment", async () => {
  const { database, store, image, copy } = await setupCopy();
  store.snapshot = snapshotWithMedia(`${image.url}?v=1`, `${image.url}#top`);
  const id = randomUUID();

  expect((await copy(id)).status).toBe(201);

  const sources = copiedSources(database.boards.get(id)!.snapshot!);
  expect(sources[0]).toMatch(new RegExp(`^/api/boards/${id}/files/[^?#]+$`));
  expect(sources[1]).toBe(sources[0]);
  expect(database.assets.size).toBe(2);
});

it.each([
  ["не создаёт копию, которая после замены ссылок больше лимита", 0],
  ["не считает удалённое в журнале размером доски", 1024 * 1024],
])("%s", async (_, deletedLength) => {
  const { database, store, image, copy } = await setupCopy();
  const snapshotOf = (length: number) => {
    const document = new Y.Doc();
    document.clientID = 1;
    const updates = [snapshotWithMedia(image.url)];
    Y.applyUpdate(document, updates[0]!);
    document.on("update", (update: Uint8Array) => updates.push(update));
    const elements = document.getMap("apeiro:elements");
    elements.set("deleted", "x".repeat(deletedLength));
    elements.delete("deleted");
    elements.set("text", "x".repeat(length));
    return {
      journal: Y.mergeUpdates(updates),
      size: Y.encodeStateAsUpdate(document).byteLength,
    };
  };
  const length = BOARD_DOCUMENT_MAX_BYTES - 1000;
  const { journal, size } = snapshotOf(
    length + BOARD_DOCUMENT_MAX_BYTES - snapshotOf(length).size - 10,
  );
  expect(size).toBeLessThanOrEqual(BOARD_DOCUMENT_MAX_BYTES);
  store.snapshot = journal;
  const id = randomUUID();

  expect((await copy(id)).status).toBe(409);

  expect(database.boards.has(id)).toBe(false);
  expect([...database.assets.values()].map(({ status }) => status)).toEqual([
    "ready",
    "deleting",
  ]);
});

it("не создаёт копию при сбое хранилища, а повтор проходит", async () => {
  const { app, database, store, image, copy } = await setupCopy();
  store.snapshot = snapshotWithMedia(image.url);
  vi.spyOn(app.get(FileStorage), "copy").mockRejectedValueOnce(
    new Error("Хранилище недоступно"),
  );
  const id = randomUUID();

  expect((await copy(id)).status).toBe(500);
  expect(database.boards.has(id)).toBe(false);
  expect([...database.assets.values()].map(({ status }) => status)).toEqual([
    "ready",
    "deleting",
  ]);

  expect((await copy(id)).status).toBe(201);
});

it("убирает скопированные файлы, если доску создать не удалось", async () => {
  const { app, database, store, image, copy } = await setupCopy();
  store.snapshot = snapshotWithMedia(image.url);
  database.board.create.mockRejectedValueOnce(new Error("База недоступна"));
  const id = randomUUID();

  expect((await copy(id)).status).toBe(500);
  await app.get(AssetsService).sweep();

  expect(await readdir(join(app.storageDir, "boards", id))).toEqual([]);
  expect(database.assets.get(image.id)).toMatchObject({ status: "ready" });
});

it("копирует доску, даже если файл пропал из хранилища", async () => {
  const { app, database, store, image, copy } = await setupCopy();
  store.snapshot = snapshotWithMedia(image.url);
  await rm(join(app.storageDir, "boards", boardId, image.id));
  const id = randomUUID();

  expect((await copy(id)).status).toBe(201);
  expect(copiedSources(database.boards.get(id)!.snapshot!)).toEqual([
    image.url,
  ]);
});
