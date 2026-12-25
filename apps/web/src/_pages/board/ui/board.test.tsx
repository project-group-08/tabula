import type { Board as BoardData } from "@tabula/contracts/http/boards";
import {
  QueryClient,
  QueryClientProvider,
  infiniteQueryOptions,
  queryOptions,
} from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { ApiRequestError } from "@/shared/api";
import { ToastProvider } from "@/shared/ui/toast";

import { Board } from "./board";

const boardId = "0b8f2f6c-3f8e-4c41-9a5e-6a3f1c2d4e5f";
const readBoard = vi.hoisted(() => vi.fn<() => Promise<BoardData>>());

vi.mock("@/shared/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/api")>()),
  boardQueryOptions: (id: string) =>
    queryOptions({
      queryKey: ["boards", id, "detail"],
      queryFn: readBoard,
      retry: false,
    }),
  commentThreadsQueryOptions: (id: string) =>
    queryOptions({
      queryKey: ["boards", id, "comments"],
      queryFn: () => Promise.resolve([]),
    }),
  boardVersionsQueryOptions: (id: string) =>
    infiniteQueryOptions({
      queryKey: ["boards", id, "versions"],
      queryFn: () => Promise.resolve({ items: [], nextCursor: null }),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: () => undefined,
    }),
}));
vi.mock("../api/board-events", () => ({ useBoardEvents: () => undefined }));
vi.mock("./live-board", () => ({
  LiveBoard: ({ title }: { title: string }) => <p>Живая доска «{title}»</p>,
}));

const data = {
  id: boardId,
  workspaceId: "7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f",
  title: "План",
  role: "editor",
  updatedAt: "2026-12-01T09:00:00.000Z",
} satisfies BoardData;

async function openBoard() {
  readBoard.mockResolvedValueOnce(data);
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <Board boardId={boardId} onProgress={() => undefined} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  expect(await screen.findByText("Живая доска «План»")).toBeVisible();
  return client;
}

it("не закрывает открытую доску, если фоновый запрос упал", async () => {
  const client = await openBoard();
  readBoard.mockRejectedValueOnce(new ApiRequestError(503));

  await act(() => client.refetchQueries({ queryKey: ["boards", boardId] }));

  expect(
    await screen.findByText("Не удалось обновить данные доски"),
  ).toBeVisible();
  expect(screen.getByText("Живая доска «План»")).toBeVisible();
});

it("закрывает доску, если сервер подтвердил, что её больше нет", async () => {
  const client = await openBoard();
  readBoard.mockRejectedValueOnce(new ApiRequestError(404));

  await act(() => client.refetchQueries({ queryKey: ["boards", boardId] }));

  expect(await screen.findByText("Доска не найдена")).toBeVisible();
  expect(screen.queryByText("Живая доска «План»")).not.toBeInTheDocument();
});
