import "reflect-metadata";
import { randomBytes } from "node:crypto";

import { Test } from "@nestjs/testing";
import { afterEach, expect, it, vi } from "vitest";

import { AppModule } from "../src/app.module.js";
import { BoardAccessNotifier } from "../src/modules/boards/access/board-access.notifier.js";
import { AssetsService } from "../src/modules/files/assets.service.js";
import { FileStorage } from "../src/modules/files/file-storage.js";
import { WorkspacesService } from "../src/modules/workspaces/workspaces.service.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

const accessToken = randomBytes(32).toString("base64url");
const workspaceId = "8aee5cc0-dedf-4ced-8f91-79c2fd3bbf34";

function mockDatabase() {
  const client = {
    session: {
      findUnique: vi
        .fn<
          () => Promise<{
            user: { id: number; username: string | null; email: string };
          } | null>
        >()
        .mockResolvedValue({
          user: { id: 7, username: "Никита", email: "user@example.test" },
        }),
    },
    workspace: {
      create: vi.fn<() => Promise<unknown>>(),
      updateManyAndReturn: vi.fn<() => Promise<unknown[]>>(),
      findFirst: vi.fn<() => Promise<unknown>>(),
      findMany: vi.fn<() => Promise<unknown[]>>(),
      deleteMany: vi.fn<() => Promise<{ count: number }>>(),
      findUnique: vi.fn<() => Promise<unknown>>(),
    },
    asset: {
      updateMany: vi
        .fn<() => Promise<{ count: number }>>()
        .mockResolvedValue({ count: 0 }),
    },
    board: {
      findMany: vi.fn<() => Promise<{ id: string }[]>>().mockResolvedValue([]),
    },
    $queryRaw: vi.fn<() => Promise<unknown[]>>().mockResolvedValue([]),
  };
  return {
    ...client,
    $transaction: <T>(run: (tx: typeof client) => Promise<T>) => run(client),
  };
}

function mockServiceDatabase() {
  const client = {
    workspace: {
      create: vi.fn<() => Promise<unknown>>(),
      updateManyAndReturn: vi.fn<() => Promise<unknown[]>>(),
      findFirst: vi.fn<() => Promise<unknown>>(),
      findMany: vi.fn<() => Promise<unknown[]>>(),
      deleteMany: vi.fn<() => Promise<{ count: number }>>(),
      findUnique: vi.fn<() => Promise<unknown>>(),
    },
    asset: {
      updateMany: vi
        .fn<() => Promise<{ count: number }>>()
        .mockResolvedValue({ count: 0 }),
    },
    board: {
      findMany: vi.fn<() => Promise<{ id: string }[]>>().mockResolvedValue([]),
    },
    $queryRaw: vi.fn<() => Promise<unknown[]>>().mockResolvedValue([]),
  };
  return {
    ...client,
    $transaction: <T>(run: (tx: typeof client) => Promise<T>) => run(client),
  };
}

async function setup(database: ReturnType<typeof mockDatabase>) {
  vi.stubEnv("REDIS_URL", "");
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService)
    .useValue(database)
    .compile();

  const app = module.createNestApplication({ logger: false });
  app.setGlobalPrefix("api");
  await app.listen(0, "127.0.0.1");
  const url = await app.getUrl();

  return {
    close: () => app.close(),
    request: (path: string, method: string, body?: object, cookie = true) =>
      fetch(`${url}/api${path}`, {
        method,
        headers: {
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...(cookie ? { Cookie: `tabula_access=${accessToken}` } : {}),
        },
        body: body && JSON.stringify(body),
      }),
  };
}

async function setupService(database: ReturnType<typeof mockServiceDatabase>) {
  const notifier = {
    boardDeleted: vi.fn<BoardAccessNotifier["boardDeleted"]>(),
  };
  const serviceModule = await Test.createTestingModule({
    providers: [
      WorkspacesService,
      AssetsService,
      { provide: PrismaService, useValue: database },
      { provide: FileStorage, useValue: {} },
      { provide: BoardAccessNotifier, useValue: notifier },
    ],
  }).compile();

  return {
    service: serviceModule.get(WorkspacesService),
    notifier,
    close: () => serviceModule.close(),
  };
}

let app: Awaited<ReturnType<typeof setup>> | undefined;
let serviceHarness: Awaited<ReturnType<typeof setupService>> | undefined;

afterEach(async () => {
  await app?.close();
  await serviceHarness?.close();
  app = undefined;
  serviceHarness = undefined;
  vi.unstubAllEnvs();
});

it("создаёт workspace через POST и привязывает владельца из сессии", async () => {
  const database = mockDatabase();
  database.workspace.create.mockResolvedValue({
    id: workspaceId,
    name: "Команда",
  });
  app = await setup(database);

  const response = await app.request("/workspaces", "POST", {
    name: "Команда",
  });

  expect(response.status).toBe(201);
  expect(await response.json()).toEqual({ id: workspaceId, name: "Команда" });
  expect(database.workspace.create).toHaveBeenCalledWith({
    data: {
      name: "Команда",
      created_by: 7,
      members: { create: { user_id: 7, role: "owner" } },
    },
  });
});

it("отклоняет создание workspace с неверным именем", async () => {
  const database = mockDatabase();
  app = await setup(database);

  const response = await app.request("/workspaces", "POST", { name: "   " });

  expect(response.status).toBe(400);
  expect(database.workspace.create).not.toHaveBeenCalled();
});

it("требует сессию для маршрутов workspace", async () => {
  const database = mockDatabase();
  app = await setup(database);

  const response = await app.request("/workspaces", "GET", undefined, false);

  expect(response.status).toBe(401);
  expect(database.workspace.findMany).not.toHaveBeenCalled();
});

it("возвращает workspace пользователя через GET", async () => {
  const database = mockDatabase();
  const workspaces = [
    {
      id: workspaceId,
      name: "Команда",
      personal_user_id: null,
      logo_asset_id: null,
      _count: { members: 3 },
    },
  ];
  database.workspace.findMany.mockResolvedValue(workspaces);
  app = await setup(database);

  const response = await app.request("/workspaces", "GET");

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    workspaces: [
      {
        id: workspaceId,
        name: "Команда",
        memberCount: 3,
        personal: false,
        logoUrl: null,
      },
    ],
  });
  expect(database.workspace.findMany).toHaveBeenCalledWith({
    where: { members: { some: { user_id: 7 } } },
    orderBy: { created_at: "asc" },
    select: {
      id: true,
      name: true,
      personal_user_id: true,
      logo_asset_id: true,
      _count: { select: { members: true } },
    },
  });
});

it("переименовывает workspace через PATCH", async () => {
  const database = mockDatabase();
  database.workspace.updateManyAndReturn.mockResolvedValue([
    { id: workspaceId, name: "Новое имя" },
  ]);
  app = await setup(database);

  const response = await app.request(`/workspaces/${workspaceId}`, "PATCH", {
    name: "Новое имя",
  });

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ id: workspaceId, name: "Новое имя" });
  expect(database.workspace.updateManyAndReturn).toHaveBeenCalledWith({
    where: {
      id: workspaceId,
      personal_user_id: null,
      members: { some: { user_id: 7, role: "owner" } },
    },
    data: { name: "Новое имя", updated_at: expect.any(Date) },
  });
});

it("отклоняет PATCH с некорректным UUID и не вызывает сервис БД", async () => {
  const database = mockDatabase();
  app = await setup(database);

  const response = await app.request("/workspaces/not-a-uuid", "PATCH", {
    name: "Новое имя",
  });

  expect(response.status).toBe(400);
  expect(database.workspace.updateManyAndReturn).not.toHaveBeenCalled();
});

it("удаляет workspace через DELETE с ответом 204", async () => {
  const database = mockDatabase();
  database.workspace.deleteMany.mockResolvedValue({ count: 1 });
  database.workspace.findFirst.mockResolvedValue({ logo: null });
  app = await setup(database);

  const response = await app.request(`/workspaces/${workspaceId}`, "DELETE");

  expect(response.status).toBe(204);
  expect(database.workspace.deleteMany).toHaveBeenCalledWith({
    where: {
      id: workspaceId,
      personal_user_id: null,
      members: { some: { user_id: 7, role: "owner" } },
    },
  });
});

it("возвращает участников workspace через GET", async () => {
  const database = mockDatabase();
  database.workspace.findFirst.mockResolvedValue({
    members: [
      {
        user_id: 7,
        role: "owner",
        user: { username: "Никита", email: "nikita@example.test" },
      },
    ],
  });
  app = await setup(database);

  const response = await app.request(
    `/workspaces/${workspaceId}/members`,
    "GET",
  );

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    members: [
      {
        userId: 7,
        username: "Никита",
        email: "nikita@example.test",
        role: "owner",
      },
    ],
  });
});

it("возвращает 404 для участников workspace, где пользователь не состоит", async () => {
  const database = mockDatabase();
  database.workspace.findFirst.mockResolvedValue(null);
  app = await setup(database);

  const response = await app.request(
    `/workspaces/${workspaceId}/members`,
    "GET",
  );

  expect(response.status).toBe(404);
});

it("сервис создаёт workspace и добавляет создателя владельцем", async () => {
  const database = mockServiceDatabase();
  const created = { id: workspaceId, name: "Команда" };
  database.workspace.create.mockResolvedValue(created);
  serviceHarness = await setupService(database);

  await expect(
    serviceHarness.service.createWorkspace("Команда", 7),
  ).resolves.toEqual(created);

  expect(database.workspace.create).toHaveBeenCalledWith({
    data: {
      name: "Команда",
      created_by: 7,
      members: { create: { user_id: 7, role: "owner" } },
    },
  });
});

it("сервис переименовывает workspace владельцу и обновляет updated_at", async () => {
  const database = mockServiceDatabase();
  const updated = { id: workspaceId, name: "Новое имя" };
  database.workspace.updateManyAndReturn.mockResolvedValue([updated]);
  serviceHarness = await setupService(database);

  await expect(
    serviceHarness.service.editWorkspace(workspaceId, "Новое имя", 7),
  ).resolves.toEqual(updated);

  expect(database.workspace.updateManyAndReturn).toHaveBeenCalledWith({
    where: {
      id: workspaceId,
      personal_user_id: null,
      members: { some: { user_id: 7, role: "owner" } },
    },
    data: { name: "Новое имя", updated_at: expect.any(Date) },
  });
});

it("сервис возвращает 404 при переименовании отсутствующего workspace", async () => {
  const database = mockServiceDatabase();
  database.workspace.updateManyAndReturn.mockResolvedValue([]);
  database.workspace.findUnique.mockResolvedValue(null);
  serviceHarness = await setupService(database);

  await expect(
    serviceHarness.service.editWorkspace(workspaceId, "Новое имя", 7),
  ).rejects.toMatchObject({ status: 404 });
});

it("сервис возвращает 403, если пользователь не владелец workspace", async () => {
  const database = mockServiceDatabase();
  database.workspace.updateManyAndReturn.mockResolvedValue([]);
  database.workspace.findUnique.mockResolvedValue({
    id: workspaceId,
    personal_user_id: null,
  });
  serviceHarness = await setupService(database);

  await expect(
    serviceHarness.service.editWorkspace(workspaceId, "Новое имя", 7),
  ).rejects.toMatchObject({
    status: 403,
    message: "Нет прав на изменение workspace",
  });
});

it("не переименовывает личное пространство даже владельцу", async () => {
  const database = mockDatabase();
  database.workspace.updateManyAndReturn.mockResolvedValue([]);
  database.workspace.findUnique.mockResolvedValue({
    id: workspaceId,
    personal_user_id: 7,
  });
  app = await setup(database);

  const response = await app.request(`/workspaces/${workspaceId}`, "PATCH", {
    name: "Новое имя",
  });

  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({
    message: "Личное пространство нельзя переименовать",
  });
});

it("сервис выбирает только workspace пользователя", async () => {
  const database = mockServiceDatabase();
  const workspaces = [
    {
      id: workspaceId,
      name: "Команда",
      personal_user_id: null,
      logo_asset_id: null,
      _count: { members: 2 },
    },
  ];
  database.workspace.findMany.mockResolvedValue(workspaces);
  serviceHarness = await setupService(database);

  await expect(serviceHarness.service.getAllWorkspaces(7)).resolves.toEqual({
    workspaces: [
      {
        id: workspaceId,
        name: "Команда",
        memberCount: 2,
        personal: false,
        logoUrl: null,
      },
    ],
  });
  expect(database.workspace.findMany).toHaveBeenCalledWith({
    where: { members: { some: { user_id: 7 } } },
    orderBy: { created_at: "asc" },
    select: {
      id: true,
      name: true,
      personal_user_id: true,
      logo_asset_id: true,
      _count: { select: { members: true } },
    },
  });
});

it("сервис ставит личное пространство пользователя первым", async () => {
  const database = mockServiceDatabase();
  const personalId = "5d2a9c1e-7b3f-4e8a-9c6d-2f1e0a3b4c5d";
  const otherPersonalId = "0b8f2f6c-3f8e-4c41-9a5e-6a3f1c2d4e5f";
  database.workspace.findMany.mockResolvedValue([
    {
      id: workspaceId,
      name: "Команда",
      personal_user_id: null,
      logo_asset_id: null,
      _count: { members: 3 },
    },
    {
      id: otherPersonalId,
      name: "Личное пространство",
      personal_user_id: 8,
      logo_asset_id: null,
      _count: { members: 2 },
    },
    {
      id: personalId,
      name: "Личное пространство",
      personal_user_id: 7,
      logo_asset_id: null,
      _count: { members: 1 },
    },
  ]);
  serviceHarness = await setupService(database);

  const { workspaces } = await serviceHarness.service.getAllWorkspaces(7);

  expect(workspaces.map(({ id, personal }) => [id, personal])).toEqual([
    [personalId, true],
    [workspaceId, false],
    [otherPersonalId, false],
  ]);
});

it("сервис удаляет workspace владельцу", async () => {
  const database = mockServiceDatabase();
  database.workspace.deleteMany.mockResolvedValue({ count: 1 });
  database.workspace.findFirst.mockResolvedValue({ logo: null });
  serviceHarness = await setupService(database);

  await expect(
    serviceHarness.service.removeWorkspace(workspaceId, 7),
  ).resolves.toBeUndefined();

  expect(database.workspace.deleteMany).toHaveBeenCalledWith({
    where: {
      id: workspaceId,
      personal_user_id: null,
      members: { some: { user_id: 7, role: "owner" } },
    },
  });
  expect(database.workspace.findUnique).not.toHaveBeenCalled();
});

it("сервис закрывает доски удалённого пространства и не трогает их при отказе", async () => {
  const database = mockServiceDatabase();
  database.workspace.findFirst.mockResolvedValue({ logo: null });
  database.board.findMany.mockResolvedValue([{ id: "a" }, { id: "b" }]);
  database.workspace.deleteMany.mockResolvedValueOnce({ count: 1 });
  serviceHarness = await setupService(database);

  await serviceHarness.service.removeWorkspace(workspaceId, 7);

  expect(serviceHarness.notifier.boardDeleted.mock.calls).toEqual([
    ["a"],
    ["b"],
  ]);

  database.workspace.deleteMany.mockResolvedValueOnce({ count: 0 });
  database.workspace.findUnique.mockResolvedValue({
    id: workspaceId,
    personal_user_id: null,
  });
  serviceHarness.notifier.boardDeleted.mockClear();
  await expect(
    serviceHarness.service.removeWorkspace(workspaceId, 7),
  ).rejects.toMatchObject({ status: 403 });
  expect(serviceHarness.notifier.boardDeleted).not.toHaveBeenCalled();
});

it("сервис читает логотип удаляемого пространства под блокировкой строки", async () => {
  const database = mockServiceDatabase();
  database.workspace.findFirst.mockResolvedValue({ logo: null });
  database.workspace.deleteMany.mockResolvedValue({ count: 1 });
  serviceHarness = await setupService(database);

  await serviceHarness.service.removeWorkspace(workspaceId, 7);

  const [locked] = database.$queryRaw.mock.invocationCallOrder;
  const [read] = database.workspace.findFirst.mock.invocationCallOrder;
  expect(locked).toBeLessThan(read!);
});

it("сервис возвращает 404 при удалении отсутствующего workspace", async () => {
  const database = mockServiceDatabase();
  database.workspace.deleteMany.mockResolvedValue({ count: 0 });
  database.workspace.findUnique.mockResolvedValue(null);
  serviceHarness = await setupService(database);

  await expect(
    serviceHarness.service.removeWorkspace(workspaceId, 7),
  ).rejects.toMatchObject({ status: 404 });
});

it("не раскрывает тип чужого пространства постороннему", async () => {
  const database = mockServiceDatabase();
  database.workspace.deleteMany.mockResolvedValue({ count: 0 });
  database.workspace.findUnique.mockResolvedValue(null);
  serviceHarness = await setupService(database);

  await expect(
    serviceHarness.service.removeWorkspace(workspaceId, 7),
  ).rejects.toMatchObject({ status: 404 });
  expect(database.workspace.findUnique).toHaveBeenCalledWith({
    where: { id: workspaceId, members: { some: { user_id: 7 } } },
    select: { id: true, personal_user_id: true },
  });
});

it("сервис возвращает 403, если пользователь не владелец при удалении", async () => {
  const database = mockServiceDatabase();
  database.workspace.deleteMany.mockResolvedValue({ count: 0 });
  database.workspace.findUnique.mockResolvedValue({
    id: workspaceId,
    personal_user_id: null,
  });
  serviceHarness = await setupService(database);

  await expect(
    serviceHarness.service.removeWorkspace(workspaceId, 7),
  ).rejects.toMatchObject({
    status: 403,
    message: "Нет прав на удаление workspace",
  });
});

it("не удаляет личное пространство даже владельцу", async () => {
  const database = mockDatabase();
  database.workspace.deleteMany.mockResolvedValue({ count: 0 });
  database.workspace.findUnique.mockResolvedValue({
    id: workspaceId,
    personal_user_id: 7,
  });
  app = await setup(database);

  const response = await app.request(`/workspaces/${workspaceId}`, "DELETE");

  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({
    message: "Личное пространство нельзя удалить",
  });
});

it("сервис форматирует список участников workspace", async () => {
  const database = mockServiceDatabase();
  database.workspace.findFirst.mockResolvedValue({
    members: [
      {
        user_id: 7,
        role: "owner",
        user: { username: "Никита", email: "nikita@example.test" },
      },
      {
        user_id: 8,
        role: "editor",
        user: { username: null, email: "andrey@example.test" },
      },
    ],
  });
  serviceHarness = await setupService(database);

  await expect(
    serviceHarness.service.getWorkspaceMembers(workspaceId, 7),
  ).resolves.toEqual({
    members: [
      {
        userId: 7,
        username: "Никита",
        email: "nikita@example.test",
        role: "owner",
      },
      {
        userId: 8,
        username: null,
        email: "andrey@example.test",
        role: "editor",
      },
    ],
  });

  expect(database.workspace.findFirst).toHaveBeenCalledWith({
    where: { id: workspaceId, members: { some: { user_id: 7 } } },
    select: {
      members: {
        select: {
          user_id: true,
          role: true,
          user: { select: { username: true, email: true } },
        },
      },
    },
  });
});

it("сервис не возвращает участников несуществующего workspace", async () => {
  const database = mockServiceDatabase();
  database.workspace.findFirst.mockResolvedValue(null);
  serviceHarness = await setupService(database);

  await expect(
    serviceHarness.service.getWorkspaceMembers(workspaceId, 7),
  ).rejects.toMatchObject({ status: 404 });
});
