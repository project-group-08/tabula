import "reflect-metadata";
import { randomBytes } from "node:crypto";
import { Readable } from "node:stream";

import { Test } from "@nestjs/testing";
import { afterEach, expect, it, vi } from "vitest";

const removed = vi.hoisted(() => new Set<string>());
vi.mock("node:fs/promises", async (original) => {
  const fs = await original<typeof import("node:fs/promises")>();
  return {
    ...fs,
    rm: async (...args: Parameters<typeof fs.rm>) => {
      removed.add(String(args[0]));
      return fs.rm(...args);
    },
  };
});

import { AppModule } from "../src/app.module.js";
import { BoardAccessNotifier } from "../src/modules/boards/access/board-access.notifier.js";
import { FileStorage } from "../src/modules/files/file-storage.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

const accessToken = randomBytes(32).toString("base64url");
const origin = "https://tabula.example.test";
const teamId = "8aee5cc0-dedf-4ced-8f91-79c2fd3bbf34";
const personalId = "5d2a9c1e-7b3f-4e8a-9c6d-2f1e0a3b4c5d";
const ownerId = 7;
const viewerId = 8;
const strangerId = 9;

const png = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const jpeg = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46,
]);

type Role = "owner" | "editor" | "viewer";
type WorkspaceRow = {
  id: string;
  name: string;
  personal_user_id: number | null;
  logo_asset_id: string | null;
  members: { user_id: number; role: Role }[];
};
type AssetRow = {
  id: string;
  mime: string;
  size_bytes: bigint;
  path: string;
  status: string;
  deleted_at: Date | null;
};
type WorkspaceWhere = {
  id: string;
  personal_user_id?: null;
  logo_asset_id?: string | null;
  members?: { some: { user_id: number; role?: Role } };
};

const permissions: Record<Role, string[]> = {
  owner: ["workspace.update"],
  editor: [],
  viewer: [],
};

function matches(row: WorkspaceRow, where: WorkspaceWhere) {
  if (where.personal_user_id === null && row.personal_user_id !== null)
    return false;
  if (
    where.logo_asset_id !== undefined &&
    row.logo_asset_id !== where.logo_asset_id
  )
    return false;
  const some = where.members?.some;
  return (
    !some ||
    row.members.some(
      (member) =>
        member.user_id === some.user_id &&
        (some.role === undefined || member.role === some.role),
    )
  );
}

function logoDatabase() {
  const state = { userId: ownerId };
  const workspaces = new Map<string, WorkspaceRow>([
    [
      teamId,
      {
        id: teamId,
        name: "Команда",
        personal_user_id: null,
        logo_asset_id: null,
        members: [
          { user_id: ownerId, role: "owner" },
          { user_id: viewerId, role: "viewer" },
        ],
      },
    ],
    [
      personalId,
      {
        id: personalId,
        name: "Личное пространство",
        personal_user_id: ownerId,
        logo_asset_id: null,
        members: [{ user_id: ownerId, role: "owner" }],
      },
    ],
  ]);
  const assets = new Map<string, AssetRow>();

  const client = {
    session: {
      findUnique: () =>
        Promise.resolve({
          user: {
            id: state.userId,
            username: "Никита",
            email: "user@example.test",
          },
        }),
    },
    workspace: {
      findFirst: ({ where }: { where: WorkspaceWhere }) => {
        const row = workspaces.get(where.id);
        if (!row || !matches(row, where)) return Promise.resolve(null);
        const logo = row.logo_asset_id ? assets.get(row.logo_asset_id) : null;
        const userId = where.members?.some.user_id;
        return Promise.resolve({
          personal_user_id: row.personal_user_id,
          logo: logo
            ? {
                id: logo.id,
                path: logo.path,
                mime: logo.mime,
                size_bytes: logo.size_bytes,
              }
            : null,
          members: row.members
            .filter((member) => member.user_id === userId)
            .map((member) => ({
              assigned_role: {
                permissions: permissions[member.role].map((code) => ({
                  permission_code: code,
                })),
              },
            })),
        });
      },
      findMany: ({
        where,
      }: {
        where: { members: { some: { user_id: number } } };
      }) =>
        Promise.resolve(
          [...workspaces.values()]
            .filter((row) => matches(row, { id: row.id, ...where }))
            .map((row) => ({
              id: row.id,
              name: row.name,
              personal_user_id: row.personal_user_id,
              logo_asset_id: row.logo_asset_id,
              _count: { members: row.members.length },
            })),
        ),
      findUnique: ({ where }: { where: { id: string } }) =>
        Promise.resolve(workspaces.get(where.id) ?? null),
      updateMany: ({
        where,
        data,
      }: {
        where: WorkspaceWhere;
        data: { logo_asset_id: string | null };
      }) => {
        const row = workspaces.get(where.id);
        if (!row || !matches(row, where)) return Promise.resolve({ count: 0 });
        row.logo_asset_id = data.logo_asset_id;
        return Promise.resolve({ count: 1 });
      },
      deleteMany: ({ where }: { where: WorkspaceWhere }) => {
        const row = workspaces.get(where.id);
        if (!row || !matches(row, where)) return Promise.resolve({ count: 0 });
        workspaces.delete(where.id);
        return Promise.resolve({ count: 1 });
      },
    },
    asset: {
      create: ({
        data,
      }: {
        data: Pick<AssetRow, "id" | "mime" | "size_bytes" | "path">;
      }) => {
        const row = { ...data, status: "pending", deleted_at: null };
        assets.set(data.id, row);
        return Promise.resolve(row);
      },
      update: ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<AssetRow>;
      }) => {
        const row = assets.get(where.id);
        if (!row) return Promise.reject(new Error("Нет файла"));
        Object.assign(row, data);
        return Promise.resolve(row);
      },
      updateMany: ({
        where,
        data,
      }: {
        where: { id?: string; status?: string; deleted_at?: null };
        data: Partial<AssetRow>;
      }) => {
        const row = where.id ? assets.get(where.id) : undefined;
        if (
          !row ||
          (where.status !== undefined && row.status !== where.status) ||
          ("deleted_at" in where && row.deleted_at !== where.deleted_at)
        ) {
          return Promise.resolve({ count: 0 });
        }
        Object.assign(row, data);
        return Promise.resolve({ count: 1 });
      },
    },
    board: {
      findMany: (): Promise<{ id: string }[]> => Promise.resolve([]),
    },
    $queryRaw: () => Promise.resolve([]),
  };

  return {
    ...client,
    $transaction: <T>(run: (tx: typeof client) => Promise<T>) => run(client),
    state,
    workspaces,
    assets,
  };
}

class MemoryStorage extends FileStorage {
  readonly files = new Map<string, Buffer>();

  async put(key: string, source: Readable) {
    const chunks: Buffer[] = [];
    for await (const chunk of source) chunks.push(Buffer.from(chunk));
    this.files.set(key, Buffer.concat(chunks));
  }

  read(key: string) {
    const file = this.files.get(key);
    return Promise.resolve(file ? Readable.from([file]) : null);
  }

  copy() {
    return Promise.resolve(false);
  }

  remove(key: string) {
    this.files.delete(key);
    return Promise.resolve();
  }
}

async function setup(database: ReturnType<typeof logoDatabase>) {
  vi.stubEnv("APP_URL", origin);
  vi.stubEnv("REDIS_URL", "");
  const storage = new MemoryStorage();
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService)
    .useValue(database)
    .overrideProvider(FileStorage)
    .useValue(storage)
    .compile();
  const app = module.createNestApplication({ logger: false });
  app.setGlobalPrefix("api");
  await app.listen(0, "127.0.0.1");
  const url = await app.getUrl();

  return {
    storage,
    close: () => app.close(),
    request: (
      path: string,
      init: RequestInit & { as?: number; withOrigin?: boolean } = {},
    ) => {
      const { as = ownerId, withOrigin = true, ...rest } = init;
      database.state.userId = as;
      const headers = new Headers(rest.headers);
      headers.set("Cookie", `tabula_access=${accessToken}`);
      if (withOrigin) {
        headers.set("Origin", origin);
      }
      return fetch(`${url}${path.startsWith("/api") ? "" : "/api"}${path}`, {
        ...rest,
        headers,
      });
    },
  };
}

function logoForm(bytes: Uint8Array, type: string, name = "logo.png") {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type }), name);
  return form;
}

let app: Awaited<ReturnType<typeof setup>> | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
  vi.unstubAllEnvs();
});

async function listLogo(workspaceId: string, as = ownerId) {
  if (!app) throw new Error("Приложение не запущено");
  const response = await app.request("/workspaces", { as });
  const { workspaces } = (await response.json()) as {
    workspaces: { id: string; logoUrl: string | null }[];
  };
  return workspaces.find(({ id }) => id === workspaceId)?.logoUrl;
}

it("владелец загружает логотип, участники видят его в списке и получают файл", async () => {
  const database = logoDatabase();
  app = await setup(database);

  const response = await app.request(`/workspaces/${teamId}/logo`, {
    method: "PUT",
    body: logoForm(png, "image/png"),
  });

  expect(response.status).toBe(200);
  const { logoUrl } = (await response.json()) as { logoUrl: string };
  expect(logoUrl).toMatch(
    new RegExp(`^/api/workspaces/${teamId}/logo/[0-9a-f-]{36}$`),
  );
  expect(await listLogo(teamId)).toBe(logoUrl);
  expect(await listLogo(teamId, viewerId)).toBe(logoUrl);
  expect(await listLogo(personalId)).toBeNull();

  const file = await app.request(logoUrl, { as: viewerId });
  expect(file.status).toBe(200);
  expect(file.headers.get("content-type")).toBe("image/png");
  expect(file.headers.get("x-content-type-options")).toBe("nosniff");
  expect(file.headers.get("cache-control")).toBe("private, no-cache");
  const etag = file.headers.get("etag")!;
  expect(etag).toBe(`"${logoUrl.split("/").at(-1)}"`);
  expect(new Uint8Array(await file.arrayBuffer())).toEqual(png);
  expect([...database.assets.values()]).toMatchObject([{ status: "ready" }]);

  const revalidate = (as: number, ifNoneMatch = etag) =>
    app!.request(logoUrl, { as, headers: { "If-None-Match": ifNoneMatch } });
  expect((await revalidate(viewerId)).status).toBe(304);
  expect((await revalidate(viewerId, `W/${etag}`)).status).toBe(304);
  expect((await revalidate(viewerId, `"other", ${etag}`)).status).toBe(304);
  expect((await revalidate(viewerId, "*")).status).toBe(304);
  expect((await revalidate(strangerId)).status).toBe(404);
  expect((await app.request(logoUrl, { as: strangerId })).status).toBe(404);
});

it("новый логотип заменяет прежний и убирает его файл", async () => {
  const database = logoDatabase();
  app = await setup(database);
  const first = (await (
    await app.request(`/workspaces/${teamId}/logo`, {
      method: "PUT",
      body: logoForm(png, "image/png"),
    })
  ).json()) as { logoUrl: string };

  const response = await app.request(`/workspaces/${teamId}/logo`, {
    method: "PUT",
    body: logoForm(jpeg, "image/jpeg", "logo.jpg"),
  });

  expect(response.status).toBe(200);
  const second = (await response.json()) as { logoUrl: string };
  expect(second.logoUrl).not.toBe(first.logoUrl);
  expect(await listLogo(teamId)).toBe(second.logoUrl);
  expect((await app.request(first.logoUrl)).status).toBe(404);
  expect(app.storage.files.size).toBe(1);
  expect([...database.assets.values()].map(({ status }) => status)).toEqual([
    "deleted",
    "ready",
  ]);
});

it("удаляет логотип пространства", async () => {
  const database = logoDatabase();
  app = await setup(database);
  const { logoUrl } = (await (
    await app.request(`/workspaces/${teamId}/logo`, {
      method: "PUT",
      body: logoForm(png, "image/png"),
    })
  ).json()) as { logoUrl: string };

  const response = await app.request(`/workspaces/${teamId}/logo`, {
    method: "DELETE",
  });

  expect(response.status).toBe(204);
  expect(await listLogo(teamId)).toBeNull();
  expect((await app.request(logoUrl)).status).toBe(404);
  expect(app.storage.files.size).toBe(0);
  expect([...database.assets.values()]).toMatchObject([{ status: "deleted" }]);
  expect(
    (await app.request(`/workspaces/${teamId}/logo`, { method: "DELETE" }))
      .status,
  ).toBe(204);
});

it("принимает только PNG и JPG до 2 МБ с настоящим содержимым", async () => {
  const database = logoDatabase();
  app = await setup(database);
  const upload = (body?: FormData) =>
    app?.request(`/workspaces/${teamId}/logo`, { method: "PUT", body });
  const gif = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
  const large = new Uint8Array(2 * 1024 * 1024 + 1);
  large.set(png);

  expect((await upload(logoForm(gif, "image/gif", "logo.gif")))?.status).toBe(
    415,
  );
  expect(
    (await upload(logoForm(new TextEncoder().encode("<svg/>"), "image/png")))
      ?.status,
  ).toBe(415);
  expect((await upload(logoForm(large, "image/png")))?.status).toBe(413);
  expect((await upload(new FormData()))?.status).toBe(400);
  expect(app.storage.files.size).toBe(0);
  expect(database.assets.size).toBe(0);
  expect(await listLogo(teamId)).toBeNull();
});

it("менять логотип может только владелец общего пространства", async () => {
  const database = logoDatabase();
  app = await setup(database);
  const put = (workspaceId: string, as: number, withOrigin = true) =>
    app?.request(`/workspaces/${workspaceId}/logo`, {
      method: "PUT",
      body: logoForm(png, "image/png"),
      as,
      withOrigin,
    });

  expect((await put(teamId, viewerId))?.status).toBe(403);
  expect(
    (
      await app.request(`/workspaces/${teamId}/logo`, {
        method: "DELETE",
        as: viewerId,
      })
    ).status,
  ).toBe(403);
  expect((await put(personalId, ownerId))?.status).toBe(403);
  expect((await put(teamId, strangerId))?.status).toBe(404);
  expect((await put(teamId, ownerId, false))?.status).toBe(403);
  expect(app.storage.files.size).toBe(0);
  expect(database.assets.size).toBe(0);
});

it("убирает файл нового логотипа, если не удалось его записать в пространство", async () => {
  const database = logoDatabase();
  app = await setup(database);
  database.$transaction = () => Promise.reject(new Error("База недоступна"));

  const response = await app.request(`/workspaces/${teamId}/logo`, {
    method: "PUT",
    body: logoForm(png, "image/png"),
  });

  expect(response.status).toBe(500);
  expect(app.storage.files.size).toBe(0);
  expect([...database.assets.values()]).toMatchObject([{ status: "deleted" }]);
});

it("не делает логотип готовым, если дочистка уже убрала его загрузку", async () => {
  const database = logoDatabase();
  app = await setup(database);
  const put = app.storage.put.bind(app.storage);
  vi.spyOn(app.storage, "put").mockImplementationOnce(async (key, source) => {
    await put(key, source);
    const row = [...database.assets.values()].find(
      (asset) => asset.path === key,
    )!;
    row.status = "deleted";
    row.deleted_at = new Date();
  });

  const response = await app.request(`/workspaces/${teamId}/logo`, {
    method: "PUT",
    body: logoForm(png, "image/png"),
  });

  expect(response.status).toBe(409);
  expect([...database.assets.values()]).toMatchObject([{ status: "deleted" }]);
  expect(app.storage.files.size).toBe(0);
});

it("помечает логотип к удалению в одной транзакции с пространством", async () => {
  const database = logoDatabase();
  app = await setup(database);
  await app.request(`/workspaces/${teamId}/logo`, {
    method: "PUT",
    body: logoForm(png, "image/png"),
  });
  database.board.findMany = () => Promise.resolve([{ id: "b" }]);
  vi.spyOn(BoardAccessNotifier.prototype, "boardDeleted").mockRejectedValue(
    new Error("Redis недоступен"),
  );

  const response = await app.request(`/workspaces/${teamId}`, {
    method: "DELETE",
  });

  expect(response.status).toBe(500);
  expect([...database.assets.values()]).toMatchObject([{ status: "deleting" }]);
});

it("удаление пространства убирает и его логотип", async () => {
  const database = logoDatabase();
  app = await setup(database);
  await app.request(`/workspaces/${teamId}/logo`, {
    method: "PUT",
    body: logoForm(png, "image/png"),
  });

  const response = await app.request(`/workspaces/${teamId}`, {
    method: "DELETE",
  });

  expect(response.status).toBe(204);
  expect(app.storage.files.size).toBe(0);
  expect([...database.assets.values()]).toMatchObject([{ status: "deleted" }]);
});

it("убирает временный файл, если id пространства неверный", async () => {
  const database = logoDatabase();
  app = await setup(database);
  removed.clear();

  const response = await app.request("/workspaces/not-a-uuid/logo", {
    method: "PUT",
    body: logoForm(png, "image/png"),
  });

  expect(response.status).toBe(400);
  expect(removed.size).toBe(1);
  expect(database.assets.size).toBe(0);
});
