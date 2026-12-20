import type { Board } from "@tabula/contracts/http/boards";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { ApiRequestError, boardKeys } from "@/shared/api";
import { ToastProvider } from "@/shared/ui/toast";

import { useRenameBoard } from "./rename-board";

const boardId = "0b8f2f6c-3f8e-4c41-9a5e-6a3f1c2d4e5f";
const rename = vi.hoisted(() => vi.fn<() => Promise<Board>>());

vi.mock("@/shared/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/api")>()),
  renameBoard: rename,
}));

const board = {
  id: boardId,
  workspaceId: "7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f",
  title: "A",
  role: "owner",
  updatedAt: "2026-12-07T10:00:00.000Z",
} satisfies Board;

function setup() {
  const client = new QueryClient();
  client.setQueryData(boardKeys.detail(boardId), board);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
  const { result } = renderHook(() => useRenameBoard(boardId), { wrapper });
  return { client, result };
}

it("поздний отказ первого переименования не затирает более новое название и роль", async () => {
  const { client, result } = setup();
  let fail!: (error: Error) => void;
  rename.mockReturnValueOnce(
    new Promise((_resolve, reject) => {
      fail = reject;
    }),
  );
  rename.mockResolvedValueOnce({ ...board, title: "C" });

  act(() => result.current.mutate("B"));
  await act(() => result.current.mutateAsync("C"));
  client.setQueryData<Board>(
    boardKeys.detail(boardId),
    (data) => data && { ...data, role: "viewer" },
  );
  await act(async () => {
    fail(new ApiRequestError(500));
    await Promise.resolve();
  });

  expect(client.getQueryData(boardKeys.detail(boardId))).toMatchObject({
    title: "C",
    role: "viewer",
  });
});
