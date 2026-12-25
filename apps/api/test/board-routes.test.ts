import { randomUUID } from "node:crypto";

import { BoardSchema } from "@tabula/contracts/http/boards";
import { afterEach, expect, it, vi } from "vitest";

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

let app: Awaited<ReturnType<typeof setupBoardApp>> | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
  vi.unstubAllEnvs();
});

function rename(url: string, body: unknown, origin = appOrigin) {
  return fetch(`${url}/boards/${boardId}`, {
    method: "PATCH",
    headers: {
      Origin: origin,
      Cookie: sessionCookie,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

it("отдаёт доску с ролью владельца её создателю", async () => {
  app = await setupBoardApp(mockDatabase());

  const response = await fetch(`${app.url}/boards/${boardId}`, {
    headers: { Cookie: sessionCookie },
  });

  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(BoardSchema.parse(await response.json())).toMatchObject({
    id: boardId,
    title: "Мозговой штурм: онбординг",
    role: "owner",
    updatedAt: "2026-12-06T10:24:00.000Z",
  });
});

it("не пускает без сессии", async () => {
  app = await setupBoardApp(mockDatabase());

  const response = await fetch(`${app.url}/boards/${boardId}`);

  expect(response.status).toBe(401);
});

it.each([
  ["доска чужого пространства", boardId],
  ["несуществующая доска", "11111111-2222-4333-8444-555555555555"],
  ["id не UUID", "not-a-uuid"],
])("отвечает 404: %s", async (_, id) => {
  app = await setupBoardApp(mockDatabase(guestId));

  const response = await fetch(`${app.url}/boards/${id}`, {
    headers: { Cookie: sessionCookie },
  });

  expect(response.status).toBe(404);
});

it("даёт чужую доску с ролью участника пространства", async () => {
  app = await setupBoardApp(mockDatabase(guestId, "viewer"));

  const response = await fetch(`${app.url}/boards/${boardId}`, {
    headers: { Cookie: sessionCookie },
  });

  expect(await response.json()).toMatchObject({ role: "viewer" });
});

it("пускает участника доски только на эту доску, без пространства", async () => {
  const database = mockDatabase();
  database.boardMembers.set(`${boardId}:${guestId}`, "editor");
  app = await setupBoardApp(database);
  const other = randomUUID();
  await create({ id: other, title: "Другая доска" });
  const open = (path: string) =>
    fetch(`${app!.url}${path}`, { headers: { Cookie: guestCookie } });

  const board = await open(`/boards/${boardId}`);

  expect(board.status).toBe(200);
  expect(await board.json()).toMatchObject({ role: "editor" });
  expect((await open(`/boards/${other}`)).status).toBe(404);
  expect((await open(`/workspaces/${workspaceId}/boards`)).status).toBe(404);
});

it("берёт более сильную из ролей в пространстве и на доске", async () => {
  const database = mockDatabase(ownerId, "viewer");
  database.boardMembers.set(`${boardId}:${guestId}`, "editor");
  app = await setupBoardApp(database);
  const open = () =>
    fetch(`${app!.url}/boards/${boardId}`, {
      headers: { Cookie: guestCookie },
    });

  expect(await (await open()).json()).toMatchObject({ role: "editor" });

  database.members.set(guestId, "editor");
  database.boardMembers.set(`${boardId}:${guestId}`, "viewer");
  expect(await (await open()).json()).toMatchObject({ role: "editor" });
});

it("переименовывает доску и обрезает пробелы", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);

  const response = await rename(app.url, { title: "  Ретро  " });

  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ title: "Ретро" });
  expect(database.board.update).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { id: boardId, deleted_at: null },
      data: { title: "Ретро" },
    }),
  );
});

it.each(["editor", "viewer"] as const)(
  "не даёт роли %s переименовать чужую доску",
  async (role) => {
    const database = mockDatabase(guestId, role);
    app = await setupBoardApp(database);

    const response = await rename(app.url, { title: "Ретро" });

    expect(response.status).toBe(403);
    expect(database.board.update).not.toHaveBeenCalled();
  },
);

it("не переименовывает доску, которую уже перенесли в корзину", async () => {
  const database = mockDatabase();
  const findBoard = database.board.findFirst.getMockImplementation()!;
  database.board.findFirst.mockImplementationOnce(async (query) => {
    const row = await findBoard(query);
    database.boards.set(boardId, { ...row!, deleted_at: new Date() });
    return row;
  });
  app = await setupBoardApp(database);

  const response = await rename(app.url, { title: "Ретро" });

  expect(response.status).toBe(404);
  expect(database.boards.get(boardId)?.title).toBe("Мозговой штурм: онбординг");
});

it("отклоняет переименование со стороннего Origin", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);

  const response = await rename(
    app.url,
    { title: "Ретро" },
    "https://other.example.test",
  );

  expect(response.status).toBe(403);
  expect(database.board.update).not.toHaveBeenCalled();
});

it("отклоняет пустое название", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);

  const response = await rename(app.url, { title: "   " });

  expect(response.status).toBe(400);
  expect(database.board.update).not.toHaveBeenCalled();
});

function create(
  body: unknown,
  { cookie = sessionCookie, origin = appOrigin, workspace = workspaceId } = {},
) {
  return fetch(`${app!.url}/workspaces/${workspace}/boards`, {
    method: "POST",
    headers: {
      Origin: origin,
      Cookie: cookie,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

it("создаёт доску, и создатель сразу её владелец", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const id = randomUUID();

  const response = await create({ id, title: "  Ретро  " });

  expect(response.status).toBe(201);
  expect(BoardSchema.parse(await response.json())).toMatchObject({
    id,
    workspaceId,
    title: "Ретро",
    role: "owner",
  });
  expect(database.boards.get(id)).toMatchObject({ created_by: ownerId });

  const opened = await fetch(`${app.url}/boards/${id}`, {
    headers: { Cookie: sessionCookie },
  });
  expect(opened.status).toBe(200);
});

it("не создаёт вторую доску при повторе запроса", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const body = { id: randomUUID(), title: "Ретро" };

  const first = await create(body);
  const repeated = await create(body);

  expect([first.status, repeated.status]).toEqual([201, 201]);
  expect(await repeated.json()).toEqual(await first.json());
  expect(database.board.create).toHaveBeenCalledTimes(1);
});

it("считает повтором запрос с id пространства в верхнем регистре", async () => {
  app = await setupBoardApp(mockDatabase());
  const body = { id: randomUUID(), title: "Ретро" };
  const workspace = workspaceId.toUpperCase();

  const first = await create(body, { workspace });
  const repeated = await create(body, { workspace });

  expect([first.status, repeated.status]).toEqual([201, 201]);
  expect(await repeated.json()).toEqual(await first.json());
});

it("считает повтором и одновременный запрос, упёршийся в первичный ключ", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const body = { id: randomUUID(), title: "Ретро" };
  // Оба запроса проверили базу до того, как первый вставил доску.
  database.board.findUnique
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce(null);

  const first = await create(body);
  const raced = await create(body);

  expect([first.status, raced.status]).toEqual([201, 201]);
  expect(await raced.json()).toMatchObject({ id: body.id, role: "owner" });
  expect(database.board.create).toHaveBeenCalledTimes(2);
  expect(database.boards.size).toBe(2);
});

it("отвечает 409 на чужой id доски", async () => {
  app = await setupBoardApp(mockDatabase(ownerId, "editor"));

  const response = await create(
    { id: boardId, title: "Чужая" },
    { cookie: guestCookie },
  );

  expect(response.status).toBe(409);
});

it("создаёт доски только участникам пространства с правом создания", async () => {
  const database = mockDatabase(ownerId, "viewer");
  app = await setupBoardApp(database);
  const body = { id: randomUUID(), title: "Ретро" };

  const statuses = [
    (await create(body, { cookie: guestCookie })).status,
    (await create(body, { workspace: randomUUID() })).status,
  ];

  expect(statuses).toEqual([403, 404]);
  expect(database.board.create).not.toHaveBeenCalled();
});

it("делает владельцами доски её создателя и владельца пространства", async () => {
  const database = mockDatabase(ownerId, "editor");
  app = await setupBoardApp(database);
  const id = randomUUID();
  await create({ id, title: "Доска Кати" }, { cookie: guestCookie });

  const roleOf = async (cookie: string) =>
    BoardSchema.parse(
      await (
        await fetch(`${app!.url}/boards/${id}`, { headers: { Cookie: cookie } })
      ).json(),
    ).role;

  expect([await roleOf(sessionCookie), await roleOf(guestCookie)]).toEqual([
    "owner",
    "owner",
  ]);
  expect(database.boards.get(id)).toMatchObject({ created_by: guestId });
});

it("не создаёт доску без сессии, со стороннего Origin и с пустым названием", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const body = { id: randomUUID(), title: "Ретро" };

  const statuses = [
    (await create(body, { cookie: "" })).status,
    (await create(body, { origin: "https://other.example.test" })).status,
    (await create({ ...body, title: " " })).status,
    (await create(body, { workspace: "не-uuid" })).status,
  ];

  expect(statuses).toEqual([401, 403, 400, 400]);
  expect(database.board.create).not.toHaveBeenCalled();
});

it("ограничивает частоту создания досок", async () => {
  app = await setupBoardApp(mockDatabase());

  const statuses: number[] = [];
  for (let index = 0; index < 31; index += 1) {
    statuses.push((await create({ id: randomUUID(), title: "Доска" })).status);
  }

  expect(statuses.at(-2)).toBe(201);
  expect(statuses.at(-1)).toBe(429);
});
