import type { GetWorkspacesResponse } from "@tabula/contracts/http/workspaces";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { setupServer } from "msw/node";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from "vitest";

import { authSessionQueryOptions } from "@/shared/api";

import { WorkspacesPage } from "./workspaces-page";

const router = vi.hoisted(() => ({
  push: vi.fn<(href: string) => void>(),
  replace: vi.fn<(href: string) => void>(),
}));

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => router,
}));

const team = {
  id: "8aee5cc0-dedf-4ced-8f91-79c2fd3bbf34",
  name: "Проектная группа",
  memberCount: 8,
  personal: false,
};
const personal = {
  id: "5d2a9c1e-7b3f-4e8a-9c6d-2f1e0a3b4c5d",
  name: "Личное пространство",
  memberCount: 1,
  personal: true,
};

let workspaces: GetWorkspacesResponse["workspaces"] = [];
const server = setupServer(
  http.get("*/api/workspaces", () => HttpResponse.json({ workspaces })),
);

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
beforeEach(() => {
  const fetch = globalThis.fetch;
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) =>
    fetch(new URL(input, window.location.origin), init),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  server.resetHandlers();
  router.replace.mockClear();
});
afterAll(() => server.close());

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(authSessionQueryOptions().queryKey, {
    username: "Никита",
    needsProfile: false,
    email: "nikita@example.com",
  });
  render(
    <QueryClientProvider client={client}>
      <WorkspacesPage />
    </QueryClientProvider>,
  );
}

it("открывает личное пространство", async () => {
  workspaces = [team, personal];
  renderPage();

  await waitFor(() =>
    expect(router.replace).toHaveBeenCalledExactlyOnceWith(`/w/${personal.id}`),
  );
});

it("не предлагает создать пространство", async () => {
  workspaces = [personal];
  renderPage();

  await waitFor(() => expect(router.replace).toHaveBeenCalledOnce());
  expect(
    screen.queryByRole("button", { name: "Создать пространство" }),
  ).not.toBeInTheDocument();
  expect(screen.queryByText("Пространств пока нет")).not.toBeInTheDocument();
});
