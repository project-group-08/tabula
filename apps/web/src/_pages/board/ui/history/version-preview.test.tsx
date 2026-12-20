import type { BoardVersionPage } from "@tabula/contracts/http/versions";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import * as Y from "yjs";

import { boardKeys } from "@/shared/api";
import { ToastProvider } from "@/shared/ui/toast";

import { BoardSessionProvider } from "../../model/board-session";
import {
  BoardUiProvider,
  useBoardUiStore,
  type BoardUiState,
} from "../../model/board-ui";
import { VersionPreview } from "./version-preview";

vi.mock("apeiro/react", () => ({ Board: () => null }));
vi.mock("../../model/presence", () => ({ usePresencePeers: () => [] }));

const boardId = "0b8f2f6c-3f8e-4c41-9a5e-6a3f1c2d4e5f";
const version = (id: string, createdAt: string) => ({
  id,
  boardId,
  createdAt,
  author: null,
  editors: [],
});
const oldest = version(
  "5d2a9c1e-7b3f-4e8a-9c6d-2f1e0a3b4c5d",
  "2026-12-01T09:00:00.000Z",
);
const newer = version(
  "8aee5cc0-dedf-4ced-8f91-79c2fd3bbf34",
  "2026-12-07T10:00:00.000Z",
);

function page(items: BoardVersionPage["items"]) {
  return { pages: [{ items, nextCursor: null }], pageParams: [undefined] };
}

it("оставляет баннер просмотра, когда версия ушла со страницы списка", () => {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity } },
  });
  client.setQueryData(boardKeys.versions(boardId), page([oldest]));
  client.setQueryData(
    boardKeys.versionSnapshot(boardId, oldest.id),
    Y.encodeStateAsUpdate(new Y.Doc()),
  );
  let store: { getState: () => BoardUiState } | undefined;
  const Grab = () => {
    store = useBoardUiStore();
    return null;
  };
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <BoardUiProvider>
          <BoardSessionProvider
            value={{
              boardId,
              role: "viewer",
              readOnly: true,
              user: { id: 1, name: "Никита" },
            }}
          >
            <Grab />
            <VersionPreview />
          </BoardSessionProvider>
        </BoardUiProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );

  act(() => store?.getState().previewVersion(oldest.id));
  expect(
    screen.getByRole("button", { name: "К текущей версии" }),
  ).toBeVisible();

  act(() => {
    client.setQueryData(boardKeys.versions(boardId), page([newer]));
  });

  expect(
    screen.getByRole("button", { name: "К текущей версии" }),
  ).toBeVisible();
});
