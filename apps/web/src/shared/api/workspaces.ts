import type { BoardListQuery } from "@tabula/contracts/http/boards";
import {
  GetWorkspacesResponseSchema,
  WorkspaceLogoSchema,
  WorkspaceMembersResponseSchema,
  WorkspaceSummarySchema,
  type CreateWorkspace,
  type EditWorkspace,
} from "@tabula/contracts/http/workspaces";
import {
  queryOptions,
  type MutationFunctionContext,
  type QueryClient,
} from "@tanstack/react-query";

import {
  AuthRequestError,
  authSessionQueryOptions,
  requestWithSession,
} from "./auth";
import { jsonBody, sessionFetch } from "./http";

export const workspaceKeys = {
  list: () => ["workspaces"] as const,
  all: (workspaceId: string) => ["workspace", workspaceId] as const,
  boards: (workspaceId: string) =>
    ["workspace", workspaceId, "boards"] as const,
  boardList: (
    workspaceId: string,
    params: Pick<BoardListQuery, "q" | "filter" | "sort" | "changed">,
  ) => ["workspace", workspaceId, "boards", params] as const,
  trash: (workspaceId: string) => ["workspace", workspaceId, "trash"] as const,
  members: (workspaceId: string) =>
    ["workspace", workspaceId, "members"] as const,
};

const createdWorkspaceSchema = WorkspaceSummarySchema.pick({
  id: true,
  name: true,
});

async function requestWorkspaces(
  client: QueryClient,
  options: Parameters<typeof requestWithSession>[1],
) {
  try {
    return await requestWithSession("/api/workspaces", options);
  } catch (error) {
    if (error instanceof AuthRequestError && error.status === 401) {
      void client.invalidateQueries(
        { queryKey: authSessionQueryOptions().queryKey, exact: true },
        { cancelRefetch: false },
      );
    }
    throw error;
  }
}

export function workspacesQueryOptions(email: string) {
  return queryOptions({
    queryKey: ["workspaces", email] as const,
    queryFn: async ({ client, signal }) => {
      const response = await requestWorkspaces(client, { signal });
      return GetWorkspacesResponseSchema.parse(await response.json())
        .workspaces;
    },
    retry: false,
    networkMode: "always",
  });
}

export async function createWorkspace(
  body: CreateWorkspace,
  { client }: MutationFunctionContext,
) {
  const response = await requestWorkspaces(client, {
    method: "POST",
    body,
  });
  return createdWorkspaceSchema.parse(await response.json());
}

function workspacePath(workspaceId: string) {
  return `workspaces/${encodeURIComponent(workspaceId)}`;
}

export async function readWorkspaceMembers(
  client: QueryClient,
  workspaceId: string,
  signal?: AbortSignal,
) {
  const response = await sessionFetch(
    client,
    `${workspacePath(workspaceId)}/members`,
    { signal },
  );
  return WorkspaceMembersResponseSchema.parse(await response.json()).members;
}

export function workspaceMembersQueryOptions(workspaceId: string) {
  return queryOptions({
    queryKey: workspaceKeys.members(workspaceId),
    queryFn: ({ client, signal }) =>
      readWorkspaceMembers(client, workspaceId, signal),
    retry: false,
  });
}

export async function renameWorkspace(
  client: QueryClient,
  workspaceId: string,
  body: EditWorkspace,
) {
  const response = await sessionFetch(client, workspacePath(workspaceId), {
    method: "PATCH",
    ...jsonBody(body),
  });
  return createdWorkspaceSchema.parse(await response.json());
}

export async function deleteWorkspace(
  client: QueryClient,
  workspaceId: string,
) {
  await sessionFetch(client, workspacePath(workspaceId), { method: "DELETE" });
}

export async function uploadWorkspaceLogo(
  client: QueryClient,
  workspaceId: string,
  file: File,
) {
  const body = new FormData();
  body.append("file", file);
  const response = await sessionFetch(
    client,
    `${workspacePath(workspaceId)}/logo`,
    { method: "PUT", body },
  );
  return WorkspaceLogoSchema.parse(await response.json());
}

export async function deleteWorkspaceLogo(
  client: QueryClient,
  workspaceId: string,
) {
  await sessionFetch(client, `${workspacePath(workspaceId)}/logo`, {
    method: "DELETE",
  });
}
