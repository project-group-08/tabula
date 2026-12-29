import * as fs from "node:fs/promises";
import { readdir } from "node:fs/promises";
import { join } from "node:path";

import { FILE_MAX_SIZE } from "@tabula/contracts/common";
import { BoardFileSchema } from "@tabula/contracts/http/files";
import sharp, { type Sharp } from "sharp";
import { afterEach, expect, it, vi } from "vitest";

import { AssetsService } from "../src/modules/files/assets.service.js";
import { BoardImageService } from "../src/modules/files/board-image.service.js";
import { FileStorage } from "../src/modules/files/file-storage.js";
import {
  appOrigin,
  boardId,
  guestCookie,
  guestId,
  mockDatabase,
  ownerId,
  sessionCookie,
  setupBoardApp,
  workspaceId,
} from "./board-app.js";

// Копия экспортов позволяет следить за readFile, сохраняя реальные операции с файлами.
vi.mock(import("node:fs/promises"), async (original) => ({
  ...(await original()),
}));

let app: Awaited<ReturnType<typeof setupBoardApp>> | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
  vi.unstubAllEnvs();
});

const png = new Uint8Array(
  await sharp({
    create: { width: 16, height: 8, channels: 4, background: "#2266ff80" },
  })
    .png()
    .toBuffer(),
);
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
    mime: "image/webp",
  });

  const response = await fetch(`${app.url.replace(/\/api$/, "")}${file.url}`, {
    headers: { Cookie: sessionCookie },
  });

  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("image/webp");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  expect(response.headers.get("cache-control")).toBe("private, no-cache");
  expect(response.headers.get("etag")).toBe(`"${file.id}"`);
  expect(response.headers.get("accept-ranges")).toBe("bytes");
  const bytes = await response.arrayBuffer();
  expect(file.size).toBe(bytes.byteLength);
  expect(await sharp(bytes).metadata()).toMatchObject({
    format: "webp",
    width: 16,
    height: 8,
    hasAlpha: true,
  });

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
it("учитывает EXIF и вписывает JPEG в 2000 × 2000 без обрезки", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const jpeg = await sharp({
    create: { width: 3000, height: 1500, channels: 3, background: "blue" },
  })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
  const created = await upload(app.url, jpeg, "image/jpeg", "photo.jpg");
  expect(created.status).toBe(201);
  const file = BoardFileSchema.parse(await created.json());
  expect(database.assets.get(file.id)).toMatchObject({
    mime: "image/webp",
    original_name: "photo.jpg",
    status: "ready",
  });
  const response = await fetch(
    `${app.url}/boards/${boardId}/files/${file.id}`,
    {
      headers: { Cookie: sessionCookie },
    },
  );
  const meta = await sharp(await response.arrayBuffer()).metadata();
  expect(meta).toMatchObject({ format: "webp", width: 1000, height: 2000 });
  expect(meta.exif).toBeUndefined();
});

async function uploadAndReadGif(url: string, gif: Buffer) {
  const created = await upload(url, gif, "image/gif");
  expect(created.status).toBe(201);
  const file = BoardFileSchema.parse(await created.json());
  const response = await fetch(`${url}/boards/${boardId}/files/${file.id}`, {
    headers: { Cookie: sessionCookie },
  });
  expect(response.status).toBe(200);
  return sharp(await response.arrayBuffer(), { animated: true });
}

it("уменьшает логический холст GIF 4000 × 4000 вместе с кадром 20 × 10 и фоном", async () => {
  app = await setupBoardApp(mockDatabase());
  // Красный кадр в левом верхнем углу, синий фон из глобальной палитры GIF.
  const gif = Buffer.from(
    "474946383961a00fa00f8000000000ffff000021f90404000000002c0000000014000a0000020c8c8fa9cbed0fa39cb4daeb0a003b",
    "hex",
  );
  const image = await uploadAndReadGif(app.url, gif);
  expect(await image.metadata()).toMatchObject({
    format: "webp",
    width: 2000,
    height: 2000,
  });
  const pixels = await image.ensureAlpha().raw().toBuffer();
  // После масштабирования красная область занимает 10 × 5 пикселей.
  expect(pixels[4 * (2 * 2000 + 4)]).toBeGreaterThan(200);
  for (const offset of [4 * 16, 4 * (10 * 2000), pixels.length - 4]) {
    expect(pixels[offset + 2]).toBeGreaterThan(200);
    expect(pixels[offset + 3]).toBe(255);
  }
});

async function animation(format: "gif" | "webp") {
  const width = 2400;
  const pageHeight = 24;
  const pixels = Buffer.alloc(width * pageHeight * 6);
  pixels.fill(255, pixels.length / 2);
  return sharp(pixels, {
    raw: { width, height: pageHeight * 2, pageHeight, channels: 3 },
  })
    [format]({ delay: [100, 250], loop: 3 })
    .toBuffer();
}

it.each(["gif", "webp"] as const)(
  "сохраняет кадры, задержки и повторы %s",
  async (format) => {
    app = await setupBoardApp(mockDatabase());
    const created = await upload(
      app.url,
      await animation(format),
      `image/${format}`,
    );
    expect(created.status).toBe(201);
    const file = BoardFileSchema.parse(await created.json());
    const response = await fetch(
      `${app.url}/boards/${boardId}/files/${file.id}`,
      {
        headers: { Cookie: sessionCookie },
      },
    );
    const image = sharp(await response.arrayBuffer(), { animated: true });
    expect(await image.metadata()).toMatchObject({
      format: "webp",
      width: 2000,
      pageHeight: 20,
      pages: 2,
      delay: [100, 250],
      loop: 3,
    });
    const raw = await image.raw().toBuffer();
    expect(raw[0]).toBeLessThan(10);
    expect(raw[raw.length / 2]).toBeGreaterThan(245);
  },
);

it("дополняет каждый кадр GIF прозрачным фоном и сохраняет задержки и повторы", async () => {
  app = await setupBoardApp(mockDatabase());
  const gif = await animation("gif");
  gif.writeUInt16LE(3000, 6);
  gif.writeUInt16LE(300, 8);
  const image = await uploadAndReadGif(app.url, gif);
  expect(await image.metadata()).toMatchObject({
    width: 2000,
    pageHeight: 200,
    pages: 2,
    delay: [100, 250],
    loop: 3,
    hasAlpha: true,
  });
  const pixels = await image.ensureAlpha().raw().toBuffer();
  for (const start of [0, pixels.length / 2]) {
    // Проверяем центр содержимого, так как на границе фильтр масштабирования смешивает пиксели.
    expect(pixels[start + 4 * (8 * 2000 + 800) + 3]).toBe(255);
    expect(pixels[start + 4 * 1900 + 3]).toBe(0);
    expect(pixels[start + 4 * 2000 * 100 + 3]).toBe(0);
  }
});

it("отклоняет APNG, повреждённый PNG и превышение общей площади кадров до записи", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const storage = vi.spyOn(app.get(FileStorage), "put");
  const apng = Buffer.concat([
    png.subarray(0, 33),
    Buffer.from("000000086163544c0000000200000000f38d9370", "hex"),
    png.subarray(33),
  ]);
  expect((await upload(app.url, apng, "image/png")).status).toBe(415);
  expect((await upload(app.url, png.slice(0, 8), "image/png")).status).toBe(
    415,
  );
  const gif = await animation("gif");
  // Меняем только размер холста GIF, чтобы не создавать два огромных кадра в тесте.
  gif.writeUInt16LE(4096, 6);
  gif.writeUInt16LE(2049, 8);
  expect((await upload(app.url, gif, "image/gif")).status).toBe(422);
  expect(database.asset.create).not.toHaveBeenCalled();
  expect(storage).not.toHaveBeenCalled();
});

it("принимает две загрузки и восемь в очередь, отклоняет одиннадцатую и освобождает место после ошибки", async () => {
  app = await setupBoardApp(mockDatabase());
  const service = app.get(BoardImageService);
  const { storageDir } = app;
  const files = Array.from({ length: 11 }, (_, id) => ({
    path: join(storageDir, String(id)),
    originalname: "file.png",
    mimetype: "image/png",
    size: png.length,
  }));
  await Promise.all(
    files.map((file, i) =>
      fs.writeFile(file.path, i === 0 ? png.slice(0, 8) : png),
    ),
  );
  const reads = vi.spyOn(fs, "readFile");
  const encoder: { toBuffer: (this: Sharp) => Promise<Buffer> } =
    sharp.prototype;
  const toBuffer = encoder.toBuffer;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let active = 0;
  let peak = 0;
  vi.spyOn(encoder, "toBuffer").mockImplementation(async function (
    this: Sharp,
  ) {
    active++;
    peak = Math.max(peak, active);
    try {
      const bytes = await toBuffer.call(this);
      await gate;
      return bytes;
    } finally {
      active--;
    }
  });
  const pending = Promise.allSettled(
    files.map((file) => service.prepare(file)),
  );
  const readsWhileBlocked = await vi
    .waitFor(() => {
      expect(active).toBeGreaterThanOrEqual(2);
      return reads.mock.calls.length;
    })
    .finally(release);
  const results = await pending;
  expect(peak).toBe(2);
  // Первый PNG повреждён. Пока два следующих кодируются, четвёртый читать нельзя.
  expect(readsWhileBlocked).toBe(3);
  expect(results[0]).toMatchObject({
    status: "rejected",
    reason: { status: 415 },
  });
  expect(results[10]).toMatchObject({
    status: "rejected",
    reason: { status: 429 },
  });
  for (const result of results.slice(1, 10)) {
    expect(result).toMatchObject({
      status: "fulfilled",
      value: { mimetype: "image/webp" },
    });
  }
  await expect(service.prepare(files[10]!)).resolves.toMatchObject({
    mimetype: "image/webp",
  });
});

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
