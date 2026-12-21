import { BoardVersionPageSchema } from "@tabula/contracts/http/versions";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";

import { boardKeys } from "./boards";
import { apiFetch } from "./http";

function versionsPath(boardId: string) {
  return `boards/${encodeURIComponent(boardId)}/versions`;
}

export async function readBoardVersions(boardId: string, cursor?: string) {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  const response = await apiFetch(`${versionsPath(boardId)}${query}`);
  return BoardVersionPageSchema.parse(await response.json());
}

export function boardVersionsQueryOptions(boardId: string) {
  return infiniteQueryOptions({
    queryKey: boardKeys.versions(boardId),
    queryFn: ({ pageParam }) => readBoardVersions(boardId, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
}

export async function readBoardVersionSnapshot(
  boardId: string,
  versionId: string,
) {
  const response = await apiFetch(
    `${versionsPath(boardId)}/${encodeURIComponent(versionId)}/snapshot`,
    { cache: "default" },
  );
  return new Uint8Array(await response.arrayBuffer());
}

export function boardVersionSnapshotQueryOptions(
  boardId: string,
  versionId: string,
) {
  return queryOptions({
    queryKey: boardKeys.versionSnapshot(boardId, versionId),
    queryFn: () => readBoardVersionSnapshot(boardId, versionId),
    staleTime: Infinity,
  });
}

export async function restoreBoardVersion(boardId: string, versionId: string) {
  await apiFetch(
    `${versionsPath(boardId)}/${encodeURIComponent(versionId)}/restore`,
    { method: "POST" },
  );
}
