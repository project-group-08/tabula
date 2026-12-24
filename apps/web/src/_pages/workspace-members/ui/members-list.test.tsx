import type { WorkspaceMembersResponse } from "@tabula/contracts/http/workspaces";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

import { MembersList } from "./members-list";

const workspaceId = "8aee5cc0-dedf-4ced-8f91-79c2fd3bbf34";
const server = setupServer(
  http.get(`*/api/workspaces/${workspaceId}/members`, () =>
    HttpResponse.json({
      members: [
        {
          userId: 1,
          username: "Никита",
          email: "nikita@example.com",
          role: "owner",
        },
        {
          userId: 2,
          username: null,
          email: "andrey@example.com",
          role: "viewer",
        },
      ],
    } satisfies WorkspaceMembersResponse),
  ),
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
});
afterAll(() => server.close());

function renderMembers() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(authSessionQueryOptions().queryKey, {
    username: "Никита",
    needsProfile: false,
    email: "nikita@example.com",
    userId: 1,
  });
  render(
    <QueryClientProvider client={client}>
      <MembersList workspaceId={workspaceId} />
    </QueryClientProvider>,
  );
}

it("показывает участников с ролями и отмечает себя", async () => {
  renderMembers();

  const list = within(
    await screen.findByRole("region", { name: "Участники пространства" }),
  );
  const [owner, viewer] = await list.findAllByRole("listitem");
  expect(owner).toHaveTextContent("Никита");
  expect(owner).toHaveTextContent("Никита(Вы)");
  expect(owner).toHaveTextContent("Владелец");
  expect(viewer).toHaveTextContent("andrey@example.com");
  expect(viewer).toHaveTextContent("Наблюдатель");
  expect(viewer).not.toHaveTextContent("(Вы)");
  expect(screen.queryByText(/в пространстве/)).not.toBeInTheDocument();
});

it("показывает скелетон строк, пока участники загружаются", async () => {
  let release = () => {};
  const loaded = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.get(`*/api/workspaces/${workspaceId}/members`, async () => {
      await loaded;
      return HttpResponse.json({ members: [] });
    }),
  );
  renderMembers();

  expect(
    await screen.findByRole("status", { name: "Загрузка участников" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("region", { name: "Участники пространства" }),
  ).toHaveAttribute("aria-busy", "true");

  release();

  expect(await screen.findByText("Никого не нашли")).toBeVisible();
  expect(
    screen.queryByRole("status", { name: "Загрузка участников" }),
  ).not.toBeInTheDocument();
});

it("ищет участников по имени и почте", async () => {
  renderMembers();
  const user = userEvent.setup();
  const list = within(
    await screen.findByRole("region", { name: "Участники пространства" }),
  );
  await list.findAllByRole("listitem");
  const search = screen.getByRole("searchbox");

  await user.type(search, "ANDREY@");
  expect(list.getAllByRole("listitem")).toHaveLength(1);
  expect(list.getByRole("listitem")).toHaveTextContent("andrey@example.com");

  await user.clear(search);
  await user.type(search, "  никита ");
  expect(list.getByRole("listitem")).toHaveTextContent("Никита");

  await user.type(search, "нет такого");
  expect(list.queryByRole("listitem")).not.toBeInTheDocument();
  expect(list.getByText("Никого не нашли")).toBeVisible();
});
