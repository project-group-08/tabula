import {
  CommentThreadSchema,
  type CommentThread,
  type CreateCommentMessage,
  type CreateCommentThread,
  type UpdateCommentMessage,
  type UpdateCommentThread,
} from "@tabula/contracts/http/comments";
import { queryOptions, type QueryClient } from "@tanstack/react-query";

import { boardKeys } from "./boards";
import { apiFetch, jsonBody } from "./http";

function commentsPath(boardId: string) {
  return `boards/${encodeURIComponent(boardId)}/comments`;
}

export async function readCommentThreads(boardId: string) {
  const response = await apiFetch(commentsPath(boardId));
  return CommentThreadSchema.array().parse(await response.json());
}

export function commentThreadsQueryOptions(boardId: string) {
  return queryOptions({
    queryKey: boardKeys.comments(boardId),
    queryFn: () => readCommentThreads(boardId),
  });
}

export function cacheCommentThread(client: QueryClient, thread: CommentThread) {
  client.setQueryData(
    boardKeys.comments(thread.boardId),
    (threads: CommentThread[] | undefined) => {
      if (!threads) return threads;
      return threads.some(({ id }) => id === thread.id)
        ? threads.map((known) => (known.id === thread.id ? thread : known))
        : [...threads, thread];
    },
  );
}

export function forgetCommentThread(
  client: QueryClient,
  boardId: string,
  threadId: string,
) {
  client.setQueryData(
    boardKeys.comments(boardId),
    (threads: CommentThread[] | undefined) =>
      threads?.filter(({ id }) => id !== threadId),
  );
}

async function sendThread(path: string, init: RequestInit) {
  const response = await apiFetch(path, init);
  return CommentThreadSchema.parse(await response.json());
}

export function createCommentThread(
  boardId: string,
  body: CreateCommentThread,
) {
  return sendThread(commentsPath(boardId), {
    method: "POST",
    ...jsonBody(body),
  });
}

export function replyCommentThread(
  boardId: string,
  threadId: string,
  body: CreateCommentMessage,
) {
  return sendThread(
    `${commentsPath(boardId)}/${encodeURIComponent(threadId)}/messages`,
    { method: "POST", ...jsonBody(body) },
  );
}

export function updateCommentThread(
  boardId: string,
  threadId: string,
  body: UpdateCommentThread,
) {
  return sendThread(
    `${commentsPath(boardId)}/${encodeURIComponent(threadId)}`,
    { method: "PATCH", ...jsonBody(body) },
  );
}

export async function deleteCommentThread(boardId: string, threadId: string) {
  await apiFetch(`${commentsPath(boardId)}/${encodeURIComponent(threadId)}`, {
    method: "DELETE",
  });
}

function messagePath(boardId: string, threadId: string, messageId: string) {
  return `${commentsPath(boardId)}/${encodeURIComponent(threadId)}/messages/${encodeURIComponent(messageId)}`;
}

export function editCommentMessage(
  boardId: string,
  threadId: string,
  messageId: string,
  body: UpdateCommentMessage,
) {
  return sendThread(messagePath(boardId, threadId, messageId), {
    method: "PATCH",
    ...jsonBody(body),
  });
}

export function deleteCommentMessage(
  boardId: string,
  threadId: string,
  messageId: string,
) {
  return sendThread(messagePath(boardId, threadId, messageId), {
    method: "DELETE",
  });
}
