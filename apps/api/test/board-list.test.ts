import { randomUUID } from "node:crypto";

import {
  BoardListPageSchema,
  BoardSchema,
  WorkspaceBoardTrashSchema,
} from "@tabula/contracts/http/boards";
import { afterEach, expect, it, vi } from "vitest";
import * as Y from "yjs";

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

type Database = ReturnType<typeof mockDatabase>;

function addBoard(
  database: Database,
  title: string,
  createdBy: number,
  extra: { updatedAt?: string; deletedAt?: string; deletedBy?: number } = {},
) {
  const id = randomUUID();
  database.boards.set(id, {
    id,
    workspace_id: workspaceId,
    title,
    created_by: createdBy,
    created_at: new Date("2026-12-02T09:00:00.000Z"),
    updated_at: new Date(extra.updatedAt ?? "2026-12-05T09:00:00.000Z"),
    deleted_at: extra.deletedAt ? new Date(extra.deletedAt) : null,
    deleted_by: extra.deletedBy ?? null,
    snapshot: null,
  });
  return id;
}

function request(
  path: string,
  {
    method = "GET",
    cookie = sessionCookie,
    body,
  }: {
    method?: string;
    cookie?: string;
    body?: unknown;
  } = {},
) {
  return fetch(`${app!.url}${path}`, {
    method,
    headers: {
      Origin: appOrigin,
      Cookie: cookie,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const boardsPath = `/workspaces/${workspaceId}/boards`;

async function listTitles(query: string, cookie = sessionCookie) {
  const response = await request(`${boardsPath}?${query}`, { cookie });
  expect(response.status).toBe(200);
  return BoardListPageSchema.parse(await response.json()).items.map(
    ({ title }) => title,
  );
}

it("ищет доски по названию без учёта регистра и сортирует", async () => {
  const database = mockDatabase();
  addBoard(database, "Ретро спринта", ownerId, {
    updatedAt: "2026-12-07T09:00:00.000Z",
  });
  addBoard(database, "Архитектура", ownerId);
  addBoard(database, "Удалённая ретро", ownerId, {
    deletedAt: "2026-12-07T10:00:00.000Z",
  });
  app = await setupBoardApp(database);

  expect(await listTitles("")).toEqual([
    "Ретро спринта",
    "Мозговой штурм: онбординг",
    "Архитектура",
  ]);
  expect(await listTitles("q=%D1%80%D0%B5%D1%82%D1%80%D0%BE")).toEqual([
    "Ретро спринта",
  ]);
  expect(await listTitles("sort=title")).toEqual([
    "Архитектура",
    "Мозговой штурм: онбординг",
    "Ретро спринта",
  ]);
});

it("ищет %, _ и обратную косую черту буквально", async () => {
  const database = mockDatabase();
  addBoard(database, "50% готово", ownerId);
  addBoard(database, "500 задач", ownerId);
  addBoard(database, "план_б", ownerId);
  addBoard(database, "план-б", ownerId);
  addBoard(database, "a\\b", ownerId);
  app = await setupBoardApp(database);

  expect(await listTitles(`q=${encodeURIComponent("50%")}`)).toEqual([
    "50% готово",
  ]);
  expect(await listTitles(`q=${encodeURIComponent("план_б")}`)).toEqual([
    "план_б",
  ]);
  expect(await listTitles(`q=${encodeURIComponent("a\\b")}`)).toEqual(["a\\b"]);
});

it("отклоняет поиск с нулевым байтом", async () => {
  app = await setupBoardApp(mockDatabase());

  expect((await request(`${boardsPath}?q=%00`)).status).toBe(400);
});

it("отдаёт автора доски и роль пользователя на ней", async () => {
  app = await setupBoardApp(mockDatabase());

  const response = await request(boardsPath);
  const [item] = BoardListPageSchema.parse(await response.json()).items;

  expect(item).toMatchObject({
    id: boardId,
    role: "owner",
    createdBy: { id: ownerId, name: "Никита" },
    createdAt: "2026-12-01T09:00:00.000Z",
  });
});

it("фильтрует свои и чужие доски", async () => {
  const database = mockDatabase(guestId, "editor");
  addBoard(database, "Доска Кати", guestId);
  app = await setupBoardApp(database);

  expect(await listTitles("filter=mine")).toEqual(["Доска Кати"]);
  expect(await listTitles("filter=shared")).toEqual([
    "Мозговой штурм: онбординг",
  ]);
});

it("не показывает доски и корзину пространства не участнику", async () => {
  app = await setupBoardApp(mockDatabase(guestId));

  expect((await request(boardsPath)).status).toBe(404);
  expect((await request(`${boardsPath}/trash`)).status).toBe(404);
});

it("отдаёт список страницами по курсору", async () => {
  const database = mockDatabase();
  for (let index = 0; index < 55; index += 1) {
    addBoard(database, `Доска ${String(index).padStart(2, "0")}`, ownerId);
  }
  app = await setupBoardApp(database);

  const first = BoardListPageSchema.parse(
    await (await request(`${boardsPath}?sort=title`)).json(),
  );
  const second = BoardListPageSchema.parse(
    await (
      await request(`${boardsPath}?sort=title&cursor=${first.nextCursor}`)
    ).json(),
  );

  expect(first.items).toHaveLength(50);
  expect(second.items).toHaveLength(6);
  expect(second.nextCursor).toBeNull();
  expect(
    new Set([...first.items, ...second.items].map(({ id }) => id)).size,
  ).toBe(56);
});

it("показывает доски, изменённые за выбранный срок", async () => {
  const day = 24 * 60 * 60 * 1000;
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
  const database = mockDatabase();
  const seeded = database.boards.get(boardId);
  if (seeded) seeded.updated_at = new Date(Date.now() - 40 * day);
  addBoard(database, "Утренняя", ownerId, {
    updatedAt: ago(2 * 60 * 60 * 1000),
  });
  addBoard(database, "Недельная", ownerId, { updatedAt: ago(3 * day) });
  addBoard(database, "Месячная", ownerId, { updatedAt: ago(20 * day) });
  app = await setupBoardApp(database);

  expect(await listTitles("changed=day")).toEqual(["Утренняя"]);
  expect(await listTitles("changed=week")).toEqual(["Утренняя", "Недельная"]);
  expect(await listTitles("changed=month")).toEqual([
    "Утренняя",
    "Недельная",
    "Месячная",
  ]);
  expect(await listTitles("changed=any")).toEqual([
    "Утренняя",
    "Недельная",
    "Месячная",
    "Мозговой штурм: онбординг",
  ]);
  expect((await request(`${boardsPath}?changed=year`)).status).toBe(400);
});

it("отклоняет список с неверным id пространства и неизвестным фильтром", async () => {
  app = await setupBoardApp(mockDatabase());

  expect((await request("/workspaces/не-uuid/boards")).status).toBe(400);
  expect((await request(`${boardsPath}?filter=starred`)).status).toBe(400);
});

it("удаляет доску в корзину и восстанавливает её", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);

  const removed = await request(`/boards/${boardId}`, { method: "DELETE" });
  expect(removed.status).toBe(204);
  expect((await request(`/boards/${boardId}`)).status).toBe(404);
  expect(await listTitles("")).toEqual([]);

  const trash = WorkspaceBoardTrashSchema.parse(
    await (await request(`${boardsPath}/trash`)).json(),
  );
  expect(trash.boards).toEqual([
    expect.objectContaining({
      id: boardId,
      title: "Мозговой штурм: онбординг",
    }),
  ]);

  const restored = await request(`/boards/${boardId}/restore`, {
    method: "POST",
  });
  expect(restored.status).toBe(200);
  expect(BoardSchema.parse(await restored.json())).toMatchObject({
    id: boardId,
    role: "owner",
  });
  // Повтор отвечает той же доской.
  expect(
    (await request(`/boards/${boardId}/restore`, { method: "POST" })).status,
  ).toBe(200);
  expect((await request(`/boards/${boardId}`)).status).toBe(200);
});

it("не даёт удалить доску не владельцу и восстановить чужую", async () => {
  const database = mockDatabase(ownerId, "editor");
  app = await setupBoardApp(database);

  expect(
    (
      await request(`/boards/${boardId}`, {
        method: "DELETE",
        cookie: guestCookie,
      })
    ).status,
  ).toBe(403);
  await request(`/boards/${boardId}`, { method: "DELETE" });

  expect(
    (
      await request(`/boards/${boardId}/restore`, {
        method: "POST",
        cookie: guestCookie,
      })
    ).status,
  ).toBe(403);
  expect(
    (await request(`/boards/${randomUUID()}/restore`, { method: "POST" }))
      .status,
  ).toBe(404);
});

it("переносит доску в корзину через маршрут пространства по роли на доске", async () => {
  const database = mockDatabase(ownerId, "editor");
  const own = addBoard(database, "Доска Кати", guestId);
  app = await setupBoardApp(database);

  const remove = (id: string, cookie = guestCookie, workspace = workspaceId) =>
    request(`/workspaces/${workspace}/boards/${id}`, {
      method: "DELETE",
      cookie,
    });

  expect((await remove(boardId)).status).toBe(403);
  expect((await remove(own, guestCookie, randomUUID())).status).toBe(404);
  expect((await remove(own)).status).toBe(204);
  expect(database.boards.get(own)).toMatchObject({
    deleted_at: expect.any(Date),
    deleted_by: guestId,
  });
  expect((await remove(own)).status).toBe(404);
  expect((await remove(boardId, sessionCookie)).status).toBe(204);
});

it("не даёт наблюдателю и постороннему удалить доску через маршрут пространства", async () => {
  const viewer = mockDatabase(ownerId, "viewer");
  app = await setupBoardApp(viewer);
  expect(
    (
      await request(`${boardsPath}/${boardId}`, {
        method: "DELETE",
        cookie: guestCookie,
      })
    ).status,
  ).toBe(403);
  await app.close();

  app = await setupBoardApp(mockDatabase(ownerId));
  expect(
    (
      await request(`${boardsPath}/${boardId}`, {
        method: "DELETE",
        cookie: guestCookie,
      })
    ).status,
  ).toBe(404);
});

it("не перезаписывает удаление, если доску убрали в корзину посреди запроса", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const update = database.board.update.getMockImplementation()!;
  const earlier = new Date("2026-12-06T09:00:00.000Z");
  database.board.update.mockImplementationOnce((args) => {
    database.boards.set(boardId, {
      ...database.boards.get(boardId)!,
      deleted_at: earlier,
      deleted_by: guestId,
    });
    return update(args);
  });

  const response = await request(`${boardsPath}/${boardId}`, {
    method: "DELETE",
  });

  expect(response.status).toBe(404);
  expect(database.boards.get(boardId)).toMatchObject({
    deleted_at: earlier,
    deleted_by: guestId,
  });
});

it("отвечает 404 на восстановление доски, удалённой навсегда посреди запроса", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  await request(`/boards/${boardId}`, { method: "DELETE" });
  const update = database.board.update.getMockImplementation()!;
  database.board.update.mockImplementationOnce((args) => {
    database.boards.delete(boardId);
    return update(args);
  });

  const response = await request(`/boards/${boardId}/restore`, {
    method: "POST",
  });

  expect(response.status).toBe(404);
});

it("не удаляет доску через маршрут пространства без допустимого Origin", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);

  const response = await fetch(`${app.url}${boardsPath}/${boardId}`, {
    method: "DELETE",
    headers: { Cookie: sessionCookie },
  });

  expect(response.status).toBe(403);
  expect(database.boards.get(boardId)?.deleted_at).toBeNull();
});

it("удаляет доску из корзины навсегда и отвязывает её файлы", async () => {
  const database = mockDatabase();
  database.assets.set("3f2a1b0c-9d8e-4f7a-8b6c-5d4e3f2a1b0c", {
    id: "3f2a1b0c-9d8e-4f7a-8b6c-5d4e3f2a1b0c",
    board_id: boardId,
    uploaded_by: ownerId,
    mime: "image/png",
    size_bytes: 68,
    original_name: "схема.png",
    path: `boards/${boardId}/3f2a1b0c-9d8e-4f7a-8b6c-5d4e3f2a1b0c`,
    status: "ready",
    created_at: new Date("2026-12-06T10:30:00.000Z"),
    deleted_at: null,
  });
  app = await setupBoardApp(database);

  expect(
    (await request(`/boards/${boardId}/permanent`, { method: "DELETE" }))
      .status,
  ).toBe(409);
  expect(database.boards.has(boardId)).toBe(true);

  await request(`/boards/${boardId}`, { method: "DELETE" });
  const removed = await request(`/boards/${boardId}/permanent`, {
    method: "DELETE",
  });

  expect(removed.status).toBe(204);
  expect(database.boards.has(boardId)).toBe(false);
  expect(
    database.assets.get("3f2a1b0c-9d8e-4f7a-8b6c-5d4e3f2a1b0c"),
  ).toMatchObject({
    board_id: null,
    status: "deleting",
    deleted_at: expect.any(Date),
  });
  const trash = WorkspaceBoardTrashSchema.parse(
    await (await request(`${boardsPath}/trash`)).json(),
  );
  expect(trash.boards).toEqual([]);
  expect(
    (await request(`/boards/${boardId}/restore`, { method: "POST" })).status,
  ).toBe(404);
  expect(
    (await request(`/boards/${boardId}/permanent`, { method: "DELETE" }))
      .status,
  ).toBe(404);
});

it("удалить навсегда может только владелец доски", async () => {
  const database = mockDatabase(ownerId, "editor");
  app = await setupBoardApp(database);
  await request(`/boards/${boardId}`, { method: "DELETE" });

  expect(
    (
      await request(`/boards/${boardId}/permanent`, {
        method: "DELETE",
        cookie: guestCookie,
      })
    ).status,
  ).toBe(403);
  expect(
    (await request(`/boards/${randomUUID()}/permanent`, { method: "DELETE" }))
      .status,
  ).toBe(404);
  expect(
    (
      await request(`/boards/${boardId}/permanent`, {
        method: "DELETE",
        cookie: "",
      })
    ).status,
  ).toBe(401);
  expect(database.boards.has(boardId)).toBe(true);
});

it("копирует доску с её содержимым, а повтор возвращает ту же копию", async () => {
  const database = mockDatabase();
  const store = new InMemoryBoardDocumentStore();
  const document = new Y.Doc();
  document.getMap("apeiro:elements").set("a", new Y.Map());
  store.snapshot = Y.encodeStateAsUpdate(document);
  app = await setupBoardApp(database, store);
  const id = randomUUID();

  const copied = await request(`/boards/${boardId}/copy`, {
    method: "POST",
    body: { id },
  });
  const repeated = await request(`/boards/${boardId}/copy`, {
    method: "POST",
    body: { id },
  });

  expect(copied.status).toBe(201);
  expect(BoardSchema.parse(await copied.json())).toMatchObject({
    id,
    workspaceId,
    title: "Мозговой штурм: онбординг (копия)",
    role: "owner",
  });
  expect(repeated.status).toBe(201);
  expect(database.board.create).toHaveBeenCalledOnce();
  const copy = new Y.Doc();
  Y.applyUpdate(copy, database.boards.get(id)!.snapshot!);
  expect(copy.getMap("apeiro:elements").has("a")).toBe(true);
});

it("копирует под заданным названием и обрезает длинное", async () => {
  const database = mockDatabase();
  database.boards.get(boardId)!.title = "х".repeat(255);
  app = await setupBoardApp(database);

  const named = await request(`/boards/${boardId}/copy`, {
    method: "POST",
    body: { id: randomUUID(), title: "Шаблон" },
  });
  const long = await request(`/boards/${boardId}/copy`, {
    method: "POST",
    body: { id: randomUUID() },
  });

  expect(await named.json()).toMatchObject({ title: "Шаблон" });
  const { title } = BoardSchema.parse(await long.json());
  expect(title).toHaveLength(255);
  expect(title.endsWith(" (копия)")).toBe(true);
});

it("не разрезает эмодзи, обрезая название копии", async () => {
  const database = mockDatabase();
  const suffix = " (копия)";
  database.boards.get(boardId)!.title =
    `${"х".repeat(255 - suffix.length - 1)}😀`;
  app = await setupBoardApp(database);

  const copied = await request(`/boards/${boardId}/copy`, {
    method: "POST",
    body: { id: randomUUID() },
  });

  const { title } = BoardSchema.parse(await copied.json());
  expect(title).toBe(`${"х".repeat(255 - suffix.length - 1)}${suffix}`);
});

it("не создаёт пустую копию, если исходную доску удалили во время копирования", async () => {
  const database = mockDatabase();
  const store = new InMemoryBoardDocumentStore();
  store.exists = false;
  app = await setupBoardApp(database, store);

  const copied = await request(`/boards/${boardId}/copy`, {
    method: "POST",
    body: { id: randomUUID() },
  });

  expect(copied.status).toBe(404);
  expect(database.board.create).not.toHaveBeenCalled();
});
