import "reflect-metadata";
import { access, readFile, rm } from "node:fs/promises";
import { Readable } from "node:stream";

import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { Test } from "@nestjs/testing";
import { AVATAR_MAX_SIZE } from "@tabula/contracts/common";
import {
  AvatarSchema,
  ProfileSchema,
  UpdateProfileSchema,
} from "@tabula/contracts/http/profile";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { AppModule } from "../src/app.module.js";
import { ACCESS_COOKIE } from "../src/modules/auth/session-cookies.js";
import { AssetsService } from "../src/modules/files/assets.service.js";
import { FileStorage } from "../src/modules/files/file-storage.js";
import { UsersModule } from "../src/modules/users/users.module.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

vi.mock("node:fs/promises", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs/promises")>();
  return { ...fs, rm: vi.fn<typeof fs.rm>(fs.rm) };
});

const origin = "https://tabula.example.test";
const headers = {
  Cookie: `tabula_access=${"a".repeat(43)}`,
  Origin: origin,
  "Content-Type": "application/json",
};
const account = { id: 8, username: "Мария", email: "user@example.test" };
const settings = {
  avatar_key: "avatar",
  tg_chat_id: 123n,
  tg_status: false,
  tg_notifications: true,
};
type ProfileRow = Omit<typeof account, "username"> & {
  username: string | null;
  profile: typeof settings | null;
};
const user = {
  update: vi.fn<() => Promise<ProfileRow>>(),
};
const userProfile = {
  findUnique: vi.fn<() => Promise<typeof settings | null>>(),
  upsert: vi.fn<() => Promise<{ avatar_key: string | null }>>(),
  updateMany:
    vi.fn<
      (args: {
        data: { avatar_key: string | null };
      }) => Promise<{ count: number }>
    >(),
};
const asset = {
  updateMany: vi.fn<() => Promise<{ count: number }>>(),
  update: vi.fn<() => Promise<void>>(),
  findUnique:
    vi.fn<
      () => Promise<
        | { id: string; path: string }
        | { mime: string; size_bytes: bigint }
        | null
      >
    >(),
};
const workspace = { findFirst: vi.fn<() => Promise<{ id: string } | null>>() };
const board = { findFirst: vi.fn<() => Promise<{ id: string } | null>>() };
const assets = {
  store: vi.fn<AssetsService["store"]>(),
  discard: vi.fn<AssetsService["discard"]>(),
};
const storage = { read: vi.fn<FileStorage["read"]>() };
const tx = { userProfile, asset, workspace, board };
let savedKey: string | null;
type Transaction = (
  run: (db: typeof tx) => Promise<unknown>,
) => Promise<unknown>;
const transaction = vi.fn<Transaction>(async (run) => {
  const snapshot = savedKey;
  try {
    return await run(tx);
  } catch (error) {
    savedKey = snapshot;
    throw error;
  }
});

async function setup() {
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService)
    .useValue({
      session: {
        findUnique: vi
          .fn<() => Promise<{ user: typeof account }>>()
          .mockResolvedValue({ user: account }),
      },
      user,
      ...tx,
      $transaction: transaction,
    })
    .overrideProvider(AssetsService)
    .useValue(assets)
    .overrideProvider(FileStorage)
    .useValue(storage)
    .compile();
  const app = module.createNestApplication({ logger: false });
  app.setGlobalPrefix("api");
  await app.listen(0, "127.0.0.1");
  return app;
}

let app: Awaited<ReturnType<typeof setup>>;
let url: string;

beforeAll(async () => {
  vi.stubEnv("APP_URL", origin);
  app = await setup();
  url = `${await app.getUrl()}/api/users/profile`;
});
beforeEach(() => {
  transaction.mockClear();
  savedKey = null;
  userProfile.findUnique.mockReset().mockResolvedValue(settings);
  user.update.mockReset();
  userProfile.upsert.mockReset().mockResolvedValue({ avatar_key: null });
  userProfile.updateMany.mockReset().mockResolvedValue({ count: 1 });
  asset.findUnique.mockReset().mockResolvedValue(null);
  asset.update.mockReset();
  asset.updateMany.mockReset().mockResolvedValue({ count: 1 });
  workspace.findFirst.mockReset().mockResolvedValue(null);
  board.findFirst.mockReset().mockResolvedValue(null);
  assets.store.mockReset();
  assets.discard.mockReset();
  storage.read.mockReset();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await app?.close();
});

it("группирует методы профиля в Swagger и описывает запрос и ответы", () => {
  const config = new DocumentBuilder()
    .addCookieAuth(ACCESS_COOKIE, { type: "apiKey" }, ACCESS_COOKIE)
    .build();
  const document = SwaggerModule.createDocument(app, config, {
    include: [UsersModule],
  });
  const path = document.paths["/api/users/profile"];
  const avatar = document.paths["/api/users/profile/avatar"];
  expect(avatar?.put?.requestBody).toHaveProperty([
    "content",
    "multipart/form-data",
  ]);
  expect(avatar?.delete?.responses).toHaveProperty("204");
  expect(document.paths["/api/users/{id}/avatar"]?.get?.tags).toEqual([
    "Пользователи",
  ]);
  expect(
    document.paths["/api/users/{id}/avatar"]?.get?.parameters,
  ).toContainEqual(
    expect.objectContaining({
      name: "id",
      in: "path",
      schema: expect.objectContaining({ pattern: "^[0-9]+$" }),
    }),
  );
  for (const operation of [path?.get, path?.patch]) {
    expect(operation?.tags).toEqual(["Пользователи"]);
    expect(operation?.security).toContainEqual({ [ACCESS_COOKIE]: [] });
    expect(operation?.responses).toHaveProperty("401");
    expect(operation?.responses["200"]).toHaveProperty([
      "content",
      "application/json",
      "schema",
      "properties",
      "tgStatus",
    ]);
  }
  expect(path?.patch?.requestBody).toHaveProperty([
    "content",
    "application/json",
    "schema",
    "properties",
    "tgNotifications",
  ]);
  for (const status of ["400", "403", "415"]) {
    expect(path?.patch?.responses).toHaveProperty(status);
  }
});

function patch(body: object, overrides: Record<string, string> = {}) {
  return fetch(url, {
    method: "PATCH",
    headers: { ...headers, ...overrides },
    body: JSON.stringify(body),
  });
}

it("возвращает профиль текущего пользователя без идентификатора чата", async () => {
  const response = await fetch(url, { headers });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const result: unknown = await response.json();
  expect(result).toEqual({
    ...account,
    avatarKey: "avatar",
    avatarUrl: "/api/users/8/avatar?v=avatar",
    tgStatus: false,
    tgNotifications: true,
  });
  expect(ProfileSchema.parse(result)).toEqual(result);
  expect(userProfile.findUnique).toHaveBeenCalledExactlyOnceWith({
    where: { user_id: account.id },
    select: { avatar_key: true, tg_status: true, tg_notifications: true },
  });
});

it("использует значения по умолчанию для пользователя без настроек", async () => {
  userProfile.findUnique.mockResolvedValueOnce(null);
  const response = await fetch(url, { headers });
  expect(await response.json()).toEqual({
    ...account,
    avatarKey: null,
    avatarUrl: null,
    tgStatus: false,
    tgNotifications: false,
  });
});

it.each([
  { body: { username: "  Иван " }, name: "Иван", notifications: undefined },
  { body: { tgNotifications: false }, name: undefined, notifications: false },
  {
    body: { username: "Анна", tgNotifications: true },
    name: "Анна",
    notifications: true,
  },
])(
  "сохраняет только переданные поля $body",
  async ({ body, name, notifications }) => {
    user.update.mockResolvedValueOnce({
      ...account,
      username: name ?? account.username,
      profile: { ...settings, tg_notifications: notifications ?? true },
    });
    const response = await patch(body);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      ...account,
      username: name ?? account.username,
      avatarKey: "avatar",
      avatarUrl: "/api/users/8/avatar?v=avatar",
      tgStatus: false,
      tgNotifications: notifications ?? true,
    });
    const data = { tg_notifications: notifications };
    expect(user.update).toHaveBeenCalledExactlyOnceWith({
      where: { id: account.id },
      data: {
        updated_at: expect.any(Date),
        ...(name !== undefined && { username: name }),
        ...(notifications !== undefined && {
          profile: { upsert: { create: data, update: data } },
        }),
      },
      select: expect.any(Object),
    });
  },
);

it.each([
  {},
  { username: " " },
  { username: "a".repeat(101) },
  { tgNotifications: "false" },
  { id: 5 },
  { username: "Иван", email: "other@example.test" },
  { avatarKey: "file" },
  { avatarUrl: "/api/users/8/avatar" },
  { tgStatus: true },
  { tgChatId: "123" },
])("отклоняет недопустимое изменение %j", async (body) => {
  expect(UpdateProfileSchema.safeParse(body).success).toBe(false);
  expect((await patch(body)).status).toBe(400);
  expect(user.update).not.toHaveBeenCalled();
});

it("проверяет сессию, источник и тип запроса", async () => {
  const body = { tgNotifications: true };
  expect((await fetch(url)).status).toBe(401);
  expect(userProfile.findUnique).not.toHaveBeenCalled();
  expect((await patch(body, { Cookie: "" })).status).toBe(401);
  expect(
    (await patch(body, { Origin: "https://other.example.test" })).status,
  ).toBe(403);
  expect((await patch(body, { "Content-Type": "text/plain" })).status).toBe(
    415,
  );
  expect(user.update).not.toHaveBeenCalled();
});

it("принимает прежний профиль без avatarUrl и проверяет новый формат", () => {
  const legacy = {
    ...account,
    avatarKey: null,
    tgStatus: false,
    tgNotifications: false,
  };
  expect(ProfileSchema.safeParse(legacy).success).toBe(true);
  expect(ProfileSchema.safeParse({ ...legacy, avatarUrl: 1 }).success).toBe(
    false,
  );
  expect(AvatarSchema.safeParse({ avatarUrl: "" }).success).toBe(false);
});

const pixel = sharp({
  create: { width: 1, height: 1, channels: 3, background: "red" },
});
const png = new Uint8Array(await pixel.clone().png().toBuffer());
const avatarHeaders = { Cookie: headers.Cookie, Origin: origin };
const previous = { id: "old", path: "users/8/avatar/old" };

function uploadAvatar(bytes = png, type = "image/png") {
  const body = new FormData();
  body.append("file", new Blob([bytes], { type }), "image");
  return fetch(`${url}/avatar`, {
    method: "PUT",
    headers: avatarHeaders,
    body,
  });
}

function getAvatar(id: number | string) {
  return fetch(new URL(`/api/users/${id}/avatar`, url), {
    headers: avatarHeaders,
  });
}

it("сохраняет аватар владельца, возвращает ссылку и убирает временный файл", async () => {
  assets.store.mockImplementationOnce(async (record, file) => {
    const bytes = await readFile(file.path);
    expect(await sharp(bytes).metadata()).toMatchObject({
      format: "webp",
      width: 512,
      height: 512,
    });
    expect(file.size).toBe(bytes.length);
    expect(record.size_bytes).toBe(bytes.length);
  });
  const result = await uploadAvatar();
  expect(result.status).toBe(200);
  const [record, file] = assets.store.mock.calls[0]!;
  expect(record).toMatchObject({
    path: `users/8/avatar/${record.id}`,
    uploaded_by: 8,
    mime: "image/webp",
    original_name: "avatar.webp",
  });
  const avatar = AvatarSchema.parse(await result.json());
  expect(avatar.avatarUrl).toBe(`/api/users/8/avatar?v=${record.id}`);
  expect(userProfile.updateMany).toHaveBeenCalledWith({
    where: { user_id: 8, avatar_key: null },
    data: { avatar_key: record.path },
  });
  expect(asset.updateMany).toHaveBeenCalledWith({
    where: { path: record.path, status: "pending", deleted_at: null },
    data: { status: "ready" },
  });
  await expect(access(file.path)).rejects.toMatchObject({ code: "ENOENT" });
  userProfile.findUnique.mockResolvedValueOnce({
    ...settings,
    avatar_key: record.path,
  });
  expect(await (await fetch(url, { headers })).json()).toMatchObject(avatar);
});

it("обрезает широкое фото по центру без растяжения и сохраняет прозрачность", async () => {
  const source = await sharp({
    create: {
      width: 2048,
      height: 1024,
      channels: 4,
      background: "transparent",
    },
  })
    .composite([
      {
        input: {
          create: { width: 512, height: 1024, channels: 4, background: "red" },
        },
        gravity: "centre",
      },
    ])
    .png()
    .toBuffer();
  let output: Buffer | undefined;
  assets.store.mockImplementationOnce(async (_, file) => {
    output = await readFile(file.path);
  });
  expect((await uploadAvatar(new Uint8Array(source))).status).toBe(200);
  const image = sharp(output);
  expect(await image.metadata()).toMatchObject({
    width: 512,
    height: 512,
    format: "webp",
    hasAlpha: true,
  });
  const alpha = await image.extractChannel("alpha").raw().toBuffer();
  // При центральной обрезке полоса занимает половину кадра, при растяжении — четверть.
  expect([alpha[64], alpha[160], alpha[352], alpha[448]]).toEqual([
    0, 255, 255, 0,
  ]);
});

it("при замене удаляет предыдущий файл и сохраняет новый", async () => {
  userProfile.upsert.mockResolvedValueOnce({ avatar_key: previous.path });
  asset.findUnique.mockResolvedValueOnce(previous);
  expect(
    (
      await uploadAvatar(
        new Uint8Array(await pixel.clone().jpeg().toBuffer()),
        "image/jpeg",
      )
    ).status,
  ).toBe(200);
  expect(asset.update).toHaveBeenCalledWith({
    where: { id: previous.id },
    data: { status: "deleting", deleted_at: expect.any(Date) },
  });
  expect(assets.store.mock.calls[0]![0].mime).toBe("image/webp");
  expect(assets.discard).toHaveBeenCalledExactlyOnceWith(previous);
});

it("принимает WebP ровно на границе ограничения размера", async () => {
  const file = new Uint8Array(AVATAR_MAX_SIZE);
  file.set(await pixel.clone().webp().toBuffer());
  expect((await uploadAvatar(file, "image/webp")).status).toBe(200);
});

it("не заменяет фото повреждённым файлом с корректной сигнатурой", async () => {
  expect((await uploadAvatar(png.slice(0, 40))).status).toBe(415);
  expect(assets.store).not.toHaveBeenCalled();
  expect(userProfile.updateMany).not.toHaveBeenCalled();
  expect(assets.discard).not.toHaveBeenCalled();
});

it("ошибка очистки не меняет результат загрузки", async () => {
  vi.mocked(rm).mockImplementationOnce(async (path) => {
    await rm(path, { force: true });
    throw new Error("Ошибка очистки");
  });
  expect((await uploadAvatar()).status).toBe(200);
});

it("откатывает ключ профиля при конфликте перевода файла в ready", async () => {
  savedKey = previous.path;
  userProfile.upsert.mockResolvedValueOnce({ avatar_key: previous.path });
  userProfile.updateMany.mockImplementationOnce(async ({ data }) => {
    savedKey = data.avatar_key;
    return { count: 1 };
  });
  asset.updateMany.mockImplementationOnce(async () => {
    expect(savedKey).toBe(assets.store.mock.calls[0]![0].path);
    return { count: 0 };
  });
  expect((await uploadAvatar()).status).toBe(409);
  expect(asset.updateMany).toHaveBeenCalledOnce();
  expect(savedKey).toBe(previous.path);
  expect(asset.update).not.toHaveBeenCalled();
  expect(assets.discard).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ path: assets.store.mock.calls[0]![0].path }),
  );
});

it("при конфликте удаляет только новую загрузку", async () => {
  userProfile.upsert.mockResolvedValueOnce({ avatar_key: previous.path });
  userProfile.updateMany.mockResolvedValueOnce({ count: 0 });
  expect((await uploadAvatar()).status).toBe(409);
  const [record] = assets.store.mock.calls[0]!;
  expect(assets.discard).toHaveBeenCalledExactlyOnceWith({
    id: record.id,
    path: record.path,
  });
  expect(asset.update).not.toHaveBeenCalled();
});

it("при сбое записи оставляет старое фото и убирает временный файл", async () => {
  assets.store.mockRejectedValueOnce(new Error("Ошибка записи"));
  expect((await uploadAvatar()).status).toBe(500);
  expect(userProfile.updateMany).not.toHaveBeenCalled();
  await expect(
    access(assets.store.mock.calls[0]![1].path),
  ).rejects.toMatchObject({ code: "ENOENT" });
});

it("отклоняет чужой Origin, отсутствие сессии, неверный формат и превышение лимита", async () => {
  const endpoint = `${url}/avatar`;
  for (const method of ["PUT", "DELETE"]) {
    expect((await fetch(endpoint, { method })).status).toBe(401);
    expect(
      (await fetch(endpoint, { method, headers: { Cookie: headers.Cookie } }))
        .status,
    ).toBe(403);
  }
  expect((await fetch(new URL("/api/users/8/avatar", url))).status).toBe(401);
  expect(
    (
      await fetch(endpoint, {
        method: "PUT",
        headers: avatarHeaders,
        body: new FormData(),
      })
    ).status,
  ).toBe(400);
  expect((await uploadAvatar(png, "image/jpeg")).status).toBe(415);
  expect((await uploadAvatar(png, "image/gif")).status).toBe(415);
  expect((await uploadAvatar(new Uint8Array(AVATAR_MAX_SIZE + 1))).status).toBe(
    413,
  );
  expect(assets.store).not.toHaveBeenCalled();
});

it("возвращает только готовое фото владельцу и участникам общего пространства или доски", async () => {
  for (const id of [8, 9, 10]) {
    const path = `users/${id}/avatar/photo`;
    userProfile.findUnique.mockResolvedValueOnce({
      ...settings,
      avatar_key: path,
    });
    asset.findUnique.mockResolvedValueOnce({
      mime: "image/png",
      size_bytes: BigInt(png.length),
    });
    storage.read.mockResolvedValueOnce(Readable.from([png]));
    if (id === 9) workspace.findFirst.mockResolvedValueOnce({ id: "shared" });
    if (id === 10) board.findFirst.mockResolvedValueOnce({ id: "board" });
    const result = await getAvatar(id);
    expect(result.status).toBe(200);
    expect(result.headers.get("content-type")).toBe("image/png");
    expect(result.headers.get("cache-control")).toBe("private, no-store");
    expect(new Uint8Array(await result.arrayBuffer())).toEqual(png);
    expect(asset.findUnique).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { path, uploaded_by: id, status: "ready", deleted_at: null },
      }),
    );
  }
  expect(board.findFirst).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      where: {
        deleted_at: null,
        AND: [10, 8].map((user_id) => ({
          OR: [
            { members: { some: { user_id } } },
            { workspace: { members: { some: { user_id } } } },
          ],
        })),
      },
    }),
  );
});

it("проверяет доступ и выбирает версию в одном снимке БД", async () => {
  const snapshot = {
    ...tx,
    workspace: {
      findFirst: vi
        .fn<typeof workspace.findFirst>()
        .mockResolvedValue({ id: "shared" }),
    },
    userProfile: {
      ...userProfile,
      findUnique: vi
        .fn<typeof userProfile.findUnique>()
        .mockResolvedValue({ ...settings, avatar_key: "users/9/avatar/a" }),
    },
  };
  transaction.mockImplementationOnce((run) => run(snapshot));
  asset.findUnique.mockResolvedValueOnce({
    mime: "image/png",
    size_bytes: BigInt(png.length),
  });
  storage.read.mockResolvedValueOnce(Readable.from([png]));
  expect((await getAvatar(9)).status).toBe(200);
  expect(storage.read).toHaveBeenCalledExactlyOnceWith("users/9/avatar/a");
  expect(transaction).toHaveBeenCalledExactlyOnceWith(expect.any(Function), {
    isolationLevel: "RepeatableRead",
  });
});

it.each(["asset", "storage"])(
  "повторяет чтение после замены фото на этапе %s",
  async (stage) => {
    const ready = { mime: "image/png", size_bytes: BigInt(png.length) };
    userProfile.findUnique
      .mockResolvedValueOnce({ ...settings, avatar_key: previous.path })
      .mockResolvedValueOnce({ ...settings, avatar_key: "users/8/avatar/new" });
    asset.findUnique
      .mockResolvedValueOnce(stage === "asset" ? null : ready)
      .mockResolvedValueOnce(ready);
    if (stage === "storage") storage.read.mockResolvedValueOnce(null);
    storage.read.mockResolvedValueOnce(Readable.from([png]));
    expect((await getAvatar(8)).status).toBe(200);
    expect(storage.read).toHaveBeenLastCalledWith("users/8/avatar/new");
  },
);

it("не повторяет обращение в хранилище для прежнего ключа", async () => {
  userProfile.findUnique.mockResolvedValue({
    ...settings,
    avatar_key: previous.path,
  });
  asset.findUnique.mockResolvedValue({
    mime: "image/png",
    size_bytes: BigInt(png.length),
  });
  storage.read.mockResolvedValue(null);
  expect((await getAvatar(8)).status).toBe(404);
  expect(storage.read).toHaveBeenCalledOnce();
  expect(userProfile.findUnique).toHaveBeenCalledTimes(2);
});

it("повторно проверяет доступ после замены фото", async () => {
  workspace.findFirst.mockResolvedValueOnce({ id: "shared" });
  userProfile.findUnique
    .mockResolvedValueOnce({ ...settings, avatar_key: "users/9/avatar/a" })
    .mockResolvedValueOnce({ ...settings, avatar_key: "users/9/avatar/b" });
  expect((await getAvatar(9)).status).toBe(404);
  expect(workspace.findFirst).toHaveBeenCalledTimes(2);
  expect(storage.read).not.toHaveBeenCalled();
});

it("отклоняет некорректные идентификаторы до обращения к профилю", async () => {
  for (const id of ["1.5", "1e2", "-1", "0", "2147483648", "0x10"]) {
    expect((await getAvatar(id)).status).toBe(400);
  }
  expect(userProfile.findUnique).not.toHaveBeenCalled();
  expect((await getAvatar(2147483647)).status).toBe(404);
});

it("скрывает недоступный и отсутствующий аватар", async () => {
  expect((await getAvatar(0)).status).toBe(400);
  expect((await getAvatar(9)).status).toBe(404);
  expect(userProfile.findUnique).not.toHaveBeenCalled();
  userProfile.findUnique.mockResolvedValueOnce(null);
  expect((await getAvatar(8)).status).toBe(404);
  expect(storage.read).not.toHaveBeenCalled();
});

it("удаляет только свой аватар и допускает повторное удаление", async () => {
  userProfile.findUnique
    .mockResolvedValueOnce({ ...settings, avatar_key: previous.path })
    .mockResolvedValueOnce(null);
  asset.findUnique.mockResolvedValueOnce(previous);
  for (let i = 0; i < 2; i++) {
    expect(
      (
        await fetch(`${url}/avatar`, {
          method: "DELETE",
          headers: avatarHeaders,
        })
      ).status,
    ).toBe(204);
  }
  expect(userProfile.updateMany).toHaveBeenCalledExactlyOnceWith({
    where: { user_id: 8, avatar_key: previous.path },
    data: { avatar_key: null },
  });
  expect(assets.discard).toHaveBeenCalledExactlyOnceWith(previous);
});
