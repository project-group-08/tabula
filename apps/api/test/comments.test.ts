import { randomUUID } from "node:crypto";

import { CommentThreadSchema } from "@tabula/contracts/http/comments";
import { BOARD_EVENTS_NAMESPACE } from "@tabula/contracts/ws";
import { afterEach, expect, it, vi } from "vitest";

import { SessionLinks } from "../src/modules/auth/session-links.js";
import {
  appOrigin,
  boardId,
  guestCookie,
  guestId,
  mockDatabase,
  ownerId,
  sessionCookie,
  setupBoardApp,
} from "./board-app.js";
import { closeSockets, connectSocket, next } from "./board-sockets.js";

let app: Awaited<ReturnType<typeof setupBoardApp>> | undefined;

afterEach(async () => {
  closeSockets();
  await app?.close();
  app = undefined;
  vi.unstubAllEnvs();
});

const anchor = { elementId: "sticky-1", dx: 12, dy: -4, x: 300, y: 120 };

function send(
  path: string,
  method: string,
  body: unknown,
  cookie = sessionCookie,
) {
  return fetch(`${app!.url}/boards/${boardId}/comments${path}`, {
    method,
    headers: {
      Origin: appOrigin,
      Cookie: cookie,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

function createThread(cookie = sessionCookie, id = randomUUID()) {
  return send(
    "",
    "POST",
    { id, messageId: randomUUID(), anchor, text: "Нужен кэш перед базой?" },
    cookie,
  );
}

it("не создаёт комментарий после отзыва ссылки между guard и записью", async () => {
  const db = mockDatabase();
  const withLinks = {
    ...db,
    shareLink: { findUnique: async () => ({ role: "viewer" }) },
  };
  app = await setupBoardApp(withLinks);
  vi.spyOn(app.get(SessionLinks), "get")
    .mockResolvedValueOnce(randomUUID())
    .mockResolvedValue(null);
  expect((await createThread(guestCookie)).status).toBe(404);
  expect(db.commentThread.create).not.toHaveBeenCalled();
});

it("создаёт ветку и сообщает о ней подписчикам", async () => {
  app = await setupBoardApp(mockDatabase());
  const events = await connectSocket(
    app.origin,
    sessionCookie,
    BOARD_EVENTS_NAMESPACE,
  );
  await events.timeout(2000).emitWithAck("board:subscribe", { boardId });

  const changed = next<{ thread: unknown }>(events, "comment:changed");
  const response = await createThread();

  expect(response.status).toBe(201);
  const thread = CommentThreadSchema.parse(await response.json());
  expect(thread).toMatchObject({
    boardId,
    anchor,
    resolved: false,
    createdBy: { id: ownerId, name: "Никита" },
    messages: [{ text: "Нужен кэш перед базой?" }],
  });
  await expect(changed).resolves.toEqual({ boardId, thread });

  const list = await fetch(`${app.url}/boards/${boardId}/comments`, {
    headers: { Cookie: sessionCookie },
  });
  expect(await list.json()).toEqual([thread]);
});

it("не создаёт дубль при повторе запроса", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const id = randomUUID();
  const body = { id, messageId: randomUUID(), anchor, text: "Повтор" };

  const first = await send("", "POST", body);
  const second = await send("", "POST", body);

  expect(await second.json()).toEqual(await first.json());
  expect(database.commentThread.create).toHaveBeenCalledTimes(1);
});

it("не создаёт дубль, когда повтор пришёл одновременно с запросом", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const body = {
    id: randomUUID(),
    messageId: randomUUID(),
    anchor,
    text: "Гонка",
  };
  // Оба запроса не нашли ветку и пошли её создавать: второй упрётся в первичный ключ.
  database.commentThread.findUnique.mockResolvedValueOnce(null);
  const first = await send("", "POST", body);
  database.commentThread.findUnique.mockResolvedValueOnce(null);
  const second = await send("", "POST", body);

  expect(second.status).toBe(201);
  expect(await second.json()).toEqual(await first.json());
  expect(database.commentThread.create).toHaveBeenCalledTimes(2);
});

it("отвечает 409 на id первого сообщения, занятый в другой ветке", async () => {
  app = await setupBoardApp(mockDatabase());
  const taken = CommentThreadSchema.parse(await (await createThread()).json());

  const response = await send("", "POST", {
    id: randomUUID(),
    messageId: taken.messages[0]!.id,
    anchor,
    text: "Чужой id",
  });

  expect(response.status).toBe(409);
});

it("отклоняет якорь с нулевым байтом в id элемента", async () => {
  app = await setupBoardApp(mockDatabase());

  const response = await send("", "POST", {
    id: randomUUID(),
    messageId: randomUUID(),
    anchor: { ...anchor, elementId: "sticky\u0000" },
    text: "Текст",
  });

  expect(response.status).toBe(400);
});

it("отвечает 404 и 400, если сообщение удалили посреди запроса", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const thread = CommentThreadSchema.parse(await (await createThread()).json());
  const reply = CommentThreadSchema.parse(
    await (
      await send(`/${thread.id}/messages`, "POST", {
        id: randomUUID(),
        text: "Ответ",
      })
    ).json(),
  );
  const replyId = reply.messages[1]!.id;
  const findThread = database.commentThread.findUnique.getMockImplementation()!;
  const thenRemove = (remove: () => Promise<unknown>) =>
    database.commentThread.findUnique.mockImplementationOnce(async (query) => {
      const found = await findThread(query);
      await remove();
      return found;
    });

  thenRemove(() =>
    database.commentMessage.deleteMany({
      where: { id: replyId, thread_id: thread.id },
    }),
  );
  const answer = await send(`/${thread.id}/messages`, "POST", {
    id: randomUUID(),
    text: "На удалённое",
    replyToId: replyId,
  });
  expect(answer.status).toBe(400);

  const edited = CommentThreadSchema.parse(
    await (
      await send(`/${thread.id}/messages`, "POST", {
        id: randomUUID(),
        text: "Ещё ответ",
      })
    ).json(),
  );
  const editedId = edited.messages.at(-1)!.id;
  thenRemove(() =>
    database.commentMessage.deleteMany({
      where: { id: editedId, thread_id: thread.id },
    }),
  );
  expect(
    (
      await send(`/${thread.id}/messages/${editedId}`, "PATCH", {
        text: "Новое",
      })
    ).status,
  ).toBe(404);
});

it("сравнивает и записывает ветку под блокировкой строки", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const thread = CommentThreadSchema.parse(await (await createThread()).json());
  database.commentThread.findUnique.mockClear();
  database.$queryRaw.mockClear();

  const response = await send(`/${thread.id}`, "PATCH", {
    resolved: false,
    anchor: { ...anchor, x: 500 },
  });

  expect(response.status).toBe(200);
  expect(database.$queryRaw.mock.calls[0]).toEqual(
    expect.arrayContaining([thread.id, boardId]),
  );
  expect(database.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
    database.commentThread.findUnique.mock.invocationCallOrder[0]!,
  );
});

it("отвечает 404, если блокировка не нашла ветку этой доски", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const thread = CommentThreadSchema.parse(await (await createThread()).json());
  database.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

  const resolved = await send(`/${thread.id}`, "PATCH", { resolved: true });
  const replied = await send(`/${thread.id}/messages`, "POST", {
    id: randomUUID(),
    text: "Ответ",
  });

  expect(resolved.status).toBe(404);
  expect(replied.status).toBe(404);
  expect(database.commentThread.update).not.toHaveBeenCalled();
  expect(database.commentMessage.create).not.toHaveBeenCalled();
});

it("рассылает снимок ветки, прочитанный под блокировкой после записи", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const thread = CommentThreadSchema.parse(await (await createThread()).json());
  const events = await connectSocket(
    app.origin,
    sessionCookie,
    BOARD_EVENTS_NAMESPACE,
  );
  await events.timeout(2000).emitWithAck("board:subscribe", { boardId });
  const lock = database.$queryRaw.getMockImplementation()!;
  database.$queryRaw
    .mockImplementationOnce(lock)
    .mockImplementationOnce(async (...args) => {
      await database.commentThread.update({
        where: { id: thread.id },
        data: { x: 999 },
      });
      return lock(...args);
    });

  const changed = next<{ thread: unknown }>(events, "comment:changed");
  const response = await send(`/${thread.id}`, "PATCH", { resolved: true });

  const latest = CommentThreadSchema.parse(await response.json());
  expect(latest).toMatchObject({ resolved: true, anchor: { x: 999 } });
  await expect(changed).resolves.toEqual({ boardId, thread: latest });
});

it("повтор запроса рассылает ветку, если рассылка после записи сорвалась", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const events = await connectSocket(
    app.origin,
    sessionCookie,
    BOARD_EVENTS_NAMESPACE,
  );
  await events.timeout(2000).emitWithAck("board:subscribe", { boardId });
  const body = {
    id: randomUUID(),
    messageId: randomUUID(),
    anchor,
    text: "Повтор",
  };
  const lock = database.$queryRaw.getMockImplementation()!;

  database.$queryRaw.mockRejectedValueOnce(new Error("База недоступна"));
  expect((await send("", "POST", body)).status).toBe(500);
  const created = next<{ thread: unknown }>(events, "comment:changed");
  const thread = await (await send("", "POST", body)).json();
  await expect(created).resolves.toEqual({ boardId, thread });

  database.$queryRaw
    .mockImplementationOnce(lock)
    .mockRejectedValueOnce(new Error("База недоступна"));
  const resolve = () => send(`/${body.id}`, "PATCH", { resolved: true });
  expect((await resolve()).status).toBe(500);
  const resolved = next<{ thread: unknown }>(events, "comment:changed");
  const latest = await (await resolve()).json();
  expect(latest).toMatchObject({ resolved: true });
  await expect(resolved).resolves.toEqual({ boardId, thread: latest });
});

it("отвечает в ветке и не дублирует ответ при повторе", async () => {
  app = await setupBoardApp(mockDatabase(ownerId, "viewer"));
  const thread = CommentThreadSchema.parse(await (await createThread()).json());
  const reply = { id: randomUUID(), text: "Да, вынесем в Redis" };

  await send(`/${thread.id}/messages`, "POST", reply, guestCookie);
  const repeated = await send(
    `/${thread.id}/messages`,
    "POST",
    reply,
    guestCookie,
  );

  const updated = CommentThreadSchema.parse(await repeated.json());
  expect(updated.messages.map(({ text, author }) => [text, author.id])).toEqual(
    [
      ["Нужен кэш перед базой?", ownerId],
      ["Да, вынесем в Redis", guestId],
    ],
  );
});

it("отвечает на конкретное сообщение ветки", async () => {
  app = await setupBoardApp(mockDatabase());
  const thread = CommentThreadSchema.parse(await (await createThread()).json());
  const question = thread.messages[0]!;

  const response = await send(`/${thread.id}/messages`, "POST", {
    id: randomUUID(),
    text: "Да, Redis",
    replyToId: question.id,
  });

  expect(response.status).toBe(201);
  const updated = CommentThreadSchema.parse(await response.json());
  expect(
    updated.messages.map(({ text, replyToId }) => [text, replyToId]),
  ).toEqual([
    ["Нужен кэш перед базой?", null],
    ["Да, Redis", question.id],
  ]);
});

it("не даёт ответить на сообщение из другой ветки", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const first = CommentThreadSchema.parse(await (await createThread()).json());
  const second = CommentThreadSchema.parse(await (await createThread()).json());

  const response = await send(`/${second.id}/messages`, "POST", {
    id: randomUUID(),
    text: "Цитата не отсюда",
    replyToId: first.messages[0]!.id,
  });

  expect(response.status).toBe(400);
  expect(database.commentMessage.create).not.toHaveBeenCalled();
});

function request(path: string, method: string, cookie = sessionCookie) {
  return fetch(`${app!.url}/boards/${boardId}/comments${path}`, {
    method,
    headers: { Origin: appOrigin, Cookie: cookie },
  });
}

it("автор правит своё сообщение, и правка видна всем", async () => {
  app = await setupBoardApp(mockDatabase());
  const thread = CommentThreadSchema.parse(await (await createThread()).json());
  const [first] = thread.messages;
  const events = await connectSocket(
    app.origin,
    sessionCookie,
    BOARD_EVENTS_NAMESPACE,
  );
  await events.timeout(2000).emitWithAck("board:subscribe", { boardId });
  const changed = next<{ thread: unknown }>(events, "comment:changed");

  const response = await send(`/${thread.id}/messages/${first!.id}`, "PATCH", {
    text: "Нужен ли кэш перед базой?",
  });

  expect(response.status).toBe(200);
  const edited = CommentThreadSchema.parse(await response.json());
  expect(edited.messages[0]).toMatchObject({
    text: "Нужен ли кэш перед базой?",
    editedAt: expect.any(String),
  });
  await expect(changed).resolves.toEqual({ boardId, thread: edited });
});

it("не даёт править и удалять чужие сообщения", async () => {
  app = await setupBoardApp(mockDatabase(ownerId, "viewer"));
  const thread = CommentThreadSchema.parse(await (await createThread()).json());
  const path = `/${thread.id}/messages/${thread.messages[0]!.id}`;

  const edit = await send(path, "PATCH", { text: "Чужая правка" }, guestCookie);
  const remove = await request(`/${thread.id}`, "DELETE", guestCookie);

  expect(edit.status).toBe(403);
  expect(remove.status).toBe(403);
});

it("удаляет свой ответ, а первое сообщение — только вместе с веткой", async () => {
  app = await setupBoardApp(mockDatabase(ownerId, "viewer"));
  const thread = CommentThreadSchema.parse(await (await createThread()).json());
  const reply = { id: randomUUID(), text: "Удалю" };
  await send(`/${thread.id}/messages`, "POST", reply, guestCookie);

  const removed = await request(
    `/${thread.id}/messages/${reply.id}`,
    "DELETE",
    guestCookie,
  );
  // Повтор после обрыва не ошибка: ответа уже нет.
  const repeated = await request(
    `/${thread.id}/messages/${reply.id}`,
    "DELETE",
    guestCookie,
  );
  const root = await request(
    `/${thread.id}/messages/${thread.messages[0]!.id}`,
    "DELETE",
  );

  expect(removed.status).toBe(200);
  expect(
    CommentThreadSchema.parse(await removed.json()).messages.map(
      ({ text }) => text,
    ),
  ).toEqual(["Нужен кэш перед базой?"]);
  expect(repeated.status).toBe(200);
  expect(root.status).toBe(400);
});

it("автор удаляет ветку с ответами и сообщает подписчикам", async () => {
  app = await setupBoardApp(mockDatabase(ownerId, "viewer"));
  const thread = CommentThreadSchema.parse(await (await createThread()).json());
  await send(
    `/${thread.id}/messages`,
    "POST",
    { id: randomUUID(), text: "Ответ" },
    guestCookie,
  );
  const events = await connectSocket(
    app.origin,
    guestCookie,
    BOARD_EVENTS_NAMESPACE,
  );
  await events.timeout(2000).emitWithAck("board:subscribe", { boardId });
  const deleted = next<unknown>(events, "comment:deleted");

  const response = await request(`/${thread.id}`, "DELETE");
  const repeated = await request(`/${thread.id}`, "DELETE");

  expect(response.status).toBe(204);
  expect(repeated.status).toBe(204);
  await expect(deleted).resolves.toEqual({ boardId, threadId: thread.id });
  const list = await fetch(`${app.url}/boards/${boardId}/comments`, {
    headers: { Cookie: sessionCookie },
  });
  expect(await list.json()).toEqual([]);
});

it("отклоняет ответ с id сообщения из другой ветки", async () => {
  app = await setupBoardApp(mockDatabase());
  const first = CommentThreadSchema.parse(await (await createThread()).json());
  const second = CommentThreadSchema.parse(await (await createThread()).json());

  const response = await send(`/${second.id}/messages`, "POST", {
    id: first.messages[0]!.id,
    text: "Чужой id",
  });

  expect(response.status).toBe(409);
});

it("даёт наблюдателю комментировать и решать только свои ветки", async () => {
  app = await setupBoardApp(mockDatabase(ownerId, "viewer"));
  const ownerThread = CommentThreadSchema.parse(
    await (await createThread()).json(),
  );
  const guestResponse = await createThread(guestCookie);
  expect(guestResponse.status).toBe(201);
  const guestThread = CommentThreadSchema.parse(await guestResponse.json());

  const foreign = await send(
    `/${ownerThread.id}`,
    "PATCH",
    { resolved: true },
    guestCookie,
  );
  const own = await send(
    `/${guestThread.id}`,
    "PATCH",
    { resolved: true },
    guestCookie,
  );
  const byOwner = await send(`/${guestThread.id}`, "PATCH", {
    resolved: false,
  });

  expect(foreign.status).toBe(403);
  expect(await own.json()).toMatchObject({ resolved: true });
  expect(await byOwner.json()).toMatchObject({ resolved: false });
});

it("даёт комментировать наблюдателю одной доски без доступа к пространству", async () => {
  const database = mockDatabase();
  database.boardMembers.set(`${boardId}:${guestId}`, "viewer");
  app = await setupBoardApp(database);

  const response = await createThread(guestCookie);

  expect(response.status).toBe(201);
  expect(await response.json()).toMatchObject({ createdBy: { id: guestId } });
});

it("не даёт комментировать без аккаунта", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);

  const response = await createThread("");

  expect(response.status).toBe(401);
  expect(database.commentThread.create).not.toHaveBeenCalled();
});

it("переносит значок и не записывает повтор того же переноса", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);
  const thread = CommentThreadSchema.parse(await (await createThread()).json());
  const moved = { elementId: null, dx: 0, dy: 0, x: 40, y: 50 };

  const first = await send(`/${thread.id}`, "PATCH", { anchor: moved });
  const repeated = await send(`/${thread.id}`, "PATCH", { anchor: moved });
  const empty = await send(`/${thread.id}`, "PATCH", {});

  expect(await first.json()).toMatchObject({ anchor: moved, resolved: false });
  expect(await repeated.json()).toMatchObject({ anchor: moved });
  expect(database.commentThread.update).toHaveBeenCalledTimes(1);
  expect(empty.status).toBe(400);
});

it("даёт наблюдателю переносить только свои значки", async () => {
  app = await setupBoardApp(mockDatabase(ownerId, "viewer"));
  const ownerThread = CommentThreadSchema.parse(
    await (await createThread()).json(),
  );
  const moved = { anchor: { elementId: null, dx: 0, dy: 0, x: 1, y: 2 } };

  const foreign = await send(`/${ownerThread.id}`, "PATCH", moved, guestCookie);

  expect(foreign.status).toBe(403);
});

it("отклоняет пустой текст и сторонний Origin", async () => {
  const database = mockDatabase();
  app = await setupBoardApp(database);

  const empty = await send("", "POST", {
    id: randomUUID(),
    messageId: randomUUID(),
    anchor,
    text: "   ",
  });
  const foreign = await fetch(`${app.url}/boards/${boardId}/comments`, {
    method: "POST",
    headers: {
      Origin: "https://other.example.test",
      Cookie: sessionCookie,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      id: randomUUID(),
      messageId: randomUUID(),
      anchor,
      text: "Текст",
    }),
  });

  expect(empty.status).toBe(400);
  expect(foreign.status).toBe(403);
  expect(database.commentThread.create).not.toHaveBeenCalled();
});

it("отвечает 404 на ветку другой доски", async () => {
  app = await setupBoardApp(mockDatabase());

  const response = await send(`/${randomUUID()}/messages`, "POST", {
    id: randomUUID(),
    text: "Ответ",
  });

  expect(response.status).toBe(404);
});

it("ограничивает частоту записей одного пользователя", async () => {
  app = await setupBoardApp(mockDatabase());

  const statuses: number[] = [];
  for (let index = 0; index < 31; index += 1) {
    statuses.push((await createThread()).status);
  }

  expect(statuses.slice(0, 30).every((status) => status === 201)).toBe(true);
  expect(statuses.at(-1)).toBe(429);
});

it("не даёт комментировать роли, у которой отозвали разрешение", async () => {
  const database = mockDatabase(ownerId, "viewer");
  app = await setupBoardApp(database);
  const thread = CommentThreadSchema.parse(await (await createThread()).json());
  database.commentRoles.delete("viewer");

  const created = await send(
    "",
    "POST",
    { id: randomUUID(), messageId: randomUUID(), anchor, text: "Вопрос" },
    guestCookie,
  );
  const replied = await send(
    `/${thread.id}/messages`,
    "POST",
    { id: randomUUID(), text: "Ответ" },
    guestCookie,
  );

  expect(created.status).toBe(403);
  expect(replied.status).toBe(403);
});
