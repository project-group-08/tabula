import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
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

import { WorkspaceLayout } from "./workspace-layout";

const route = vi.hoisted(() => ({
  params: {} as Record<string, string>,
  segments: [] as string[],
}));

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({
    push: vi.fn<(href: string) => void>(),
    replace: vi.fn<(href: string) => void>(),
  }),
  useParams: () => route.params,
  useSelectedLayoutSegments: () => route.segments,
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
const server = setupServer(
  http.get("*/api/workspaces", () =>
    HttpResponse.json({ workspaces: [personal, team] }),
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

function navigate(workspaceId: string | undefined, section?: string) {
  route.params = workspaceId === undefined ? {} : { workspaceId };
  route.segments = [workspaceId, section].filter(
    (segment) => segment !== undefined,
  );
}

function layout(content: string) {
  return (
    <WorkspaceLayout>
      <h1>{content}</h1>
    </WorkspaceLayout>
  );
}

it("оставляет сайдбар на месте при смене раздела и пространства", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(authSessionQueryOptions().queryKey, {
    username: "Никита",
    needsProfile: false,
    email: "nikita@example.com",
  });
  navigate(personal.id);
  const view = render(
    <QueryClientProvider client={client}>
      {layout("Доски")}
    </QueryClientProvider>,
  );
  const sidebar = screen.getByRole("complementary", {
    name: "Рабочее пространство",
  });
  const nav = () =>
    within(
      screen.getByRole("navigation", {
        name: "Разделы рабочего пространства",
      }),
    );
  expect(await nav().findByRole("link", { name: "Доски" })).toHaveAttribute(
    "aria-current",
    "page",
  );

  navigate(personal.id, "trash");
  view.rerender(
    <QueryClientProvider client={client}>
      {layout("Корзина")}
    </QueryClientProvider>,
  );
  expect(screen.getByRole("heading", { name: "Корзина" })).toBeVisible();
  expect(nav().getByRole("link", { name: "Корзина" })).toHaveAttribute(
    "aria-current",
    "page",
  );

  navigate(team.id, "members");
  view.rerender(
    <QueryClientProvider client={client}>
      {layout("Участники")}
    </QueryClientProvider>,
  );
  expect(
    screen.getByRole("button", { name: "Проектная группа 8 участников" }),
  ).toBeVisible();
  expect(nav().getByRole("link", { name: "Участники" })).toHaveAttribute(
    "href",
    `/w/${team.id}/members`,
  );
  expect(
    screen.getByRole("complementary", { name: "Рабочее пространство" }),
  ).toBe(sidebar);
});

it("на /w показывает личное пространство и раздел досок", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(authSessionQueryOptions().queryKey, {
    username: "Никита",
    needsProfile: false,
    email: "nikita@example.com",
  });
  navigate(undefined);
  render(
    <QueryClientProvider client={client}>
      {layout("Доски")}
    </QueryClientProvider>,
  );

  expect(
    await screen.findByRole("button", {
      name: "Личное пространство 1 участник",
    }),
  ).toBeVisible();
  expect(screen.getByRole("link", { name: "Доски" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});
