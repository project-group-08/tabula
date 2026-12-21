import type { Board } from "@tabula/contracts/http/boards";
import type { WorkspaceSummary } from "@tabula/contracts/http/workspaces";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import {
  authSessionQueryOptions,
  boardKeys,
  workspacesQueryOptions,
} from "@/shared/api";
import { ToastProvider } from "@/shared/ui/toast";
import { TooltipProvider } from "@/shared/ui/tooltip";

import { BoardSessionProvider } from "../../model/board-session";
import { BoardUiProvider } from "../../model/board-ui";
import { BoardTopBar } from "./board-top-bar";

vi.mock("../presence/presence-avatars", () => ({
  PresenceAvatars: () => null,
}));
vi.mock("../share/share", () => ({ Share: () => null }));
vi.mock("../connection/connection", () => ({ ConnectionLabel: () => null }));

const email = "nikita@example.com";
const board = {
  id: "0b8f2f6c-3f8e-4c41-9a5e-6a3f1c2d4e5f",
  workspaceId: "7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f",
  title: "План",
  role: "editor",
  updatedAt: "2026-12-07T10:00:00.000Z",
} satisfies Board;
const personal = {
  id: "5d2a9c1e-7b3f-4e8a-9c6d-2f1e0a3b4c5d",
  name: "Личное",
  logoUrl: null,
  memberCount: 1,
  personal: true,
} satisfies WorkspaceSummary;

function renderTopBar(workspaces: WorkspaceSummary[]) {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity } },
  });
  client.setQueryData(boardKeys.detail(board.id), board);
  client.setQueryData(authSessionQueryOptions().queryKey, {
    username: "Никита",
    needsProfile: false,
    email,
  });
  client.setQueryData(workspacesQueryOptions(email).queryKey, workspaces);
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <TooltipProvider>
          <BoardUiProvider>
            <BoardSessionProvider
              value={{
                boardId: board.id,
                role: "editor",
                readOnly: false,
                user: { id: 1, name: "Никита" },
              }}
            >
              <BoardTopBar title={board.title} status="connected" />
            </BoardSessionProvider>
          </BoardUiProvider>
        </TooltipProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

it("участника одной доски ведёт к своим пространствам, а не в чужое", async () => {
  renderTopBar([personal]);

  expect(
    await screen.findByRole("link", { name: "Ко всем доскам" }),
  ).toHaveAttribute("href", "/w");
});

it("участника пространства ведёт к доскам этого пространства", async () => {
  renderTopBar([
    personal,
    { ...personal, id: board.workspaceId, name: "Команда", personal: false },
  ]);

  expect(
    await screen.findByRole("link", { name: "Ко всем доскам" }),
  ).toHaveAttribute("href", `/w/${board.workspaceId}`);
});

it("редактору не даёт переименовать доску: это может только владелец", () => {
  renderTopBar([personal]);

  expect(
    screen.queryByRole("button", { name: "План" }),
  ).not.toBeInTheDocument();
});
