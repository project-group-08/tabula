import { QueryClient } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";

import { boardKeys } from "@/shared/api";

import { boardEventHandlers } from "./board-events";

const boardId = "0b8f2f6c-3f8e-4c41-9a5e-6a3f1c2d4e5f";
const board = {
  id: boardId,
  workspaceId: "7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f",
  title: "Ретро",
  role: "editor" as const,
  updatedAt: "2026-12-07T10:00:00.000Z",
};

function setup() {
  const client = new QueryClient();
  client.setQueryData(boardKeys.detail(boardId), board);
  return { client, handlers: boardEventHandlers(client, boardId) };
}

it("меняет название и роль доски в кэше", () => {
  const { client, handlers } = setup();

  handlers.onMetaChanged?.({ boardId, title: "План" });
  handlers.onAccessChanged?.({ boardId, role: "viewer" });

  expect(client.getQueryData(boardKeys.detail(boardId))).toMatchObject({
    title: "План",
    role: "viewer",
  });
});

it("при отзыве доступа помечает доску устаревшей, а не пишет роль", () => {
  const { client, handlers } = setup();

  handlers.onAccessChanged?.({ boardId, role: null });

  const state = client.getQueryState(boardKeys.detail(boardId));
  expect(state?.isInvalidated).toBe(true);
  expect(state?.data).toMatchObject({ role: "editor" });
});

it("при отзыве доступа не трогает комментарии и версии", () => {
  const { client, handlers } = setup();
  client.setQueryData(boardKeys.comments(boardId), []);
  client.setQueryData(boardKeys.versions(boardId), []);

  handlers.onAccessChanged?.({ boardId, role: null });
  handlers.onSubscribeDenied?.("Нет доступа");

  expect(client.getQueryState(boardKeys.comments(boardId))?.isInvalidated).toBe(
    false,
  );
  expect(client.getQueryState(boardKeys.versions(boardId))?.isInvalidated).toBe(
    false,
  );
});

it("помечает устаревшим список версий", () => {
  const { client, handlers } = setup();
  client.setQueryData(boardKeys.versions(boardId), []);

  handlers.onVersionCreated?.({ boardId });

  expect(client.getQueryState(boardKeys.versions(boardId))?.isInvalidated).toBe(
    true,
  );
});

it("помечает устаревшим список версий, но не снимки версий", () => {
  const { client, handlers } = setup();
  const snapshot = boardKeys.versionSnapshot(boardId, "version-1");
  client.setQueryData(boardKeys.versions(boardId), []);
  client.setQueryData(snapshot, new Uint8Array());

  handlers.onVersionCreated?.({ boardId });

  expect(client.getQueryState(snapshot)?.isInvalidated).toBe(false);
});

it("после входа в канал перечитывает доску, версии и комментарии", () => {
  const { client, handlers } = setup();
  client.setQueryData(boardKeys.versions(boardId), []);
  client.setQueryData(boardKeys.comments(boardId), []);

  handlers.onSubscribed?.();

  for (const key of [
    boardKeys.detail(boardId),
    boardKeys.versions(boardId),
    boardKeys.comments(boardId),
  ]) {
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  }
});

it("кладёт ветку комментария из события на место прежней", () => {
  const { client, handlers } = setup();
  const author = { id: 2, name: "Андрей" };
  const thread = {
    id: "5d6e7f80-9a1b-4c2d-8e3f-4a5b6c7d8e9f",
    boardId,
    anchor: { elementId: null, dx: 0, dy: 0, x: 1, y: 2 },
    createdBy: author,
    resolved: false,
    createdAt: "2026-12-07T10:00:00.000Z",
    messages: [],
  };
  client.setQueryData(boardKeys.comments(boardId), [thread]);

  handlers.onCommentChanged?.({
    boardId,
    thread: { ...thread, resolved: true },
  });
  handlers.onCommentChanged?.({
    boardId,
    thread: { ...thread, id: "6e7f8091-ab2c-4d3e-9f40-5b6c7d8e9fa0" },
  });

  expect(client.getQueryData(boardKeys.comments(boardId))).toEqual([
    { ...thread, resolved: true },
    { ...thread, id: "6e7f8091-ab2c-4d3e-9f40-5b6c7d8e9fa0" },
  ]);
});

it("убирает удалённую ветку из кэша, повтор события ничего не ломает", () => {
  const { client, handlers } = setup();
  const kept = { id: "6e7f8091-ab2c-4d3e-9f40-5b6c7d8e9fa0" };
  const gone = { id: "5d6e7f80-9a1b-4c2d-8e3f-4a5b6c7d8e9f" };
  client.setQueryData(boardKeys.comments(boardId), [gone, kept]);

  handlers.onCommentDeleted?.({ boardId, threadId: gone.id });
  handlers.onCommentDeleted?.({ boardId, threadId: gone.id });

  expect(client.getQueryData(boardKeys.comments(boardId))).toEqual([kept]);
});

it("сообщает о восстановлении версии и обновляет историю", () => {
  const client = new QueryClient();
  const onRestored = vi.fn<(message: unknown) => void>();
  client.setQueryData(boardKeys.versions(boardId), []);
  const message = {
    boardId,
    versionId: "7f8091a2-bc3d-4e4f-a051-6c7d8e9fa0b1",
    versionCreatedAt: "2026-12-07T09:00:00.000Z",
    restoredBy: { id: 2, name: "Андрей" },
  };

  boardEventHandlers(client, boardId, onRestored).onVersionRestored?.(message);

  expect(onRestored).toHaveBeenCalledWith(message);
  expect(client.getQueryState(boardKeys.versions(boardId))?.isInvalidated).toBe(
    true,
  );
});
