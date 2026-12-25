import {
  BoardListPageSchema,
  BoardSchema,
  WorkspaceBoardTrashSchema,
  type BoardListQuery,
  type CopyBoard,
  type CreateBoard,
  type UpdateBoard,
} from "@tabula/contracts/http/boards";
import {
  infiniteQueryOptions,
  queryOptions,
  type QueryClient,
} from "@tanstack/react-query";

import { ApiRequestError, jsonBody, sessionFetch } from "./http";
import { workspaceKeys } from "./workspaces";

export const boardKeys = {
  all: (boardId: string) => ["boards", boardId] as const,
  detail: (boardId: string) => ["boards", boardId, "detail"] as const,
  comments: (boardId: string) => ["boards", boardId, "comments"] as const,
  versions: (boardId: string) => ["boards", boardId, "versions"] as const,
  versionSnapshot: (boardId: string, versionId: string) =>
    ["boards", boardId, "version-snapshots", versionId] as const,
};

export type BoardListParams = Pick<
  BoardListQuery,
  "q" | "filter" | "sort" | "changed"
>;

function boardPath(boardId: string) {
  return `boards/${encodeURIComponent(boardId)}`;
}

function workspaceBoardsPath(workspaceId: string) {
  return `workspaces/${encodeURIComponent(workspaceId)}/boards`;
}

function retryUnlessClientError(failures: number, error: Error) {
  return (
    !(error instanceof ApiRequestError && error.status < 500) && failures < 2
  );
}

export async function readBoard(
  client: QueryClient,
  boardId: string,
  signal?: AbortSignal,
) {
  const response = await sessionFetch(client, boardPath(boardId), { signal });
  return BoardSchema.parse(await response.json());
}

export function boardQueryOptions(boardId: string) {
  return queryOptions({
    queryKey: boardKeys.detail(boardId),
    queryFn: ({ client, signal }) => readBoard(client, boardId, signal),
    retry: retryUnlessClientError,
  });
}

export async function createBoard(
  client: QueryClient,
  workspaceId: string,
  body: CreateBoard,
) {
  const response = await sessionFetch(
    client,
    workspaceBoardsPath(workspaceId),
    {
      method: "POST",
      ...jsonBody(body),
    },
  );
  return BoardSchema.parse(await response.json());
}

export async function renameBoard(
  client: QueryClient,
  boardId: string,
  body: UpdateBoard,
) {
  const response = await sessionFetch(client, boardPath(boardId), {
    method: "PATCH",
    ...jsonBody(body),
  });
  return BoardSchema.parse(await response.json());
}

export async function readBoardList(
  client: QueryClient,
  workspaceId: string,
  params: BoardListParams,
  cursor: string | null,
  signal?: AbortSignal,
) {
  const search = new URLSearchParams({
    filter: params.filter,
    sort: params.sort,
    changed: params.changed,
  });
  if (params.q) search.set("q", params.q);
  if (cursor) search.set("cursor", cursor);

  const response = await sessionFetch(
    client,
    `${workspaceBoardsPath(workspaceId)}?${search}`,
    { signal },
  );
  return BoardListPageSchema.parse(await response.json());
}

export function boardListQueryOptions(
  workspaceId: string,
  params: BoardListParams,
) {
  return infiniteQueryOptions({
    queryKey: workspaceKeys.boardList(workspaceId, params),
    queryFn: ({ client, signal, pageParam }) =>
      readBoardList(client, workspaceId, params, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    retry: retryUnlessClientError,
  });
}

export async function readBoardTrash(
  client: QueryClient,
  workspaceId: string,
  signal?: AbortSignal,
) {
  const response = await sessionFetch(
    client,
    `${workspaceBoardsPath(workspaceId)}/trash`,
    { signal },
  );
  return WorkspaceBoardTrashSchema.parse(await response.json()).boards;
}

export function boardTrashQueryOptions(workspaceId: string) {
  return queryOptions({
    queryKey: workspaceKeys.trash(workspaceId),
    queryFn: ({ client, signal }) =>
      readBoardTrash(client, workspaceId, signal),
    retry: retryUnlessClientError,
  });
}

export async function copyBoard(
  client: QueryClient,
  boardId: string,
  body: CopyBoard,
) {
  const response = await sessionFetch(client, `${boardPath(boardId)}/copy`, {
    method: "POST",
    ...jsonBody(body),
  });
  return BoardSchema.parse(await response.json());
}

export async function moveBoardToTrash(client: QueryClient, boardId: string) {
  await sessionFetch(client, boardPath(boardId), { method: "DELETE" });
}

export async function deleteBoardPermanently(
  client: QueryClient,
  boardId: string,
) {
  await sessionFetch(client, `${boardPath(boardId)}/permanent`, {
    method: "DELETE",
  });
}

export async function restoreBoard(client: QueryClient, boardId: string) {
  const response = await sessionFetch(client, `${boardPath(boardId)}/restore`, {
    method: "POST",
  });
  return BoardSchema.parse(await response.json());
}
