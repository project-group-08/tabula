import type { GetWorkspacesResponse } from "@tabula/contracts/http/workspaces";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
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

import { AppShell } from "./app-shell";
import story from "./app-shell.stories";

const router = vi.hoisted(() => ({
  push: vi.fn<(href: string) => void>(),
  replace: vi.fn<(href: string) => void>(),
}));

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => router,
}));

const profile = {
  username: "Никита",
  email: "nikita@example.com",
  needsProfile: false,
};
const team = {
  id: "8aee5cc0-dedf-4ced-8f91-79c2fd3bbf34",
  name: "Проектная группа",
  memberCount: 8,
  personal: false,
};
const design = {
  id: "97c64a2d-c26a-4f4a-9bcb-68f822dd1a45",
  name: "Команда дизайна",
  memberCount: 2,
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
    HttpResponse.json({
      workspaces: [team, design],
    } satisfies GetWorkspacesResponse),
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
  router.push.mockClear();
});
afterAll(() => server.close());

function renderPage(workspaceId?: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(authSessionQueryOptions().queryKey, profile);
  render(
    <QueryClientProvider client={client}>
      <AppShell workspaceId={workspaceId} section="trash">
        <h1>Содержимое раздела</h1>
      </AppShell>
    </QueryClientProvider>,
  );
  return client;
}

it("показывает пространство из адреса и переходит в выбранное", async () => {
  renderPage(design.id);
  const user = userEvent.setup();
  const trigger = await screen.findByRole("button", {
    name: "Команда дизайна 2 участника",
  });
  expect(screen.getByText(profile.email)).toBeVisible();
  expect(
    screen.getByRole("heading", { name: "Содержимое раздела" }),
  ).toBeVisible();
  const nav = within(
    screen.getByRole("navigation", { name: "Разделы рабочего пространства" }),
  );
  expect(nav.getByRole("link", { name: "Доски" })).toHaveAttribute(
    "href",
    `/w/${design.id}`,
  );
  expect(nav.getByRole("link", { name: "Участники" })).toHaveAttribute(
    "href",
    `/w/${design.id}/members`,
  );
  expect(nav.getByRole("link", { name: "Настройки" })).toHaveAttribute(
    "href",
    `/w/${design.id}/settings`,
  );
  expect(nav.getByRole("link", { name: "Корзина" })).toHaveAttribute(
    "aria-current",
    "page",
  );

  await user.click(trigger);
  await user.click(
    await screen.findByRole("menuitemradio", {
      name: "Проектная группа 8 участников",
    }),
  );
  expect(router.push).toHaveBeenCalledExactlyOnceWith(`/w/${team.id}/trash`);
});

it("показывает скелетон переключателя, пока пространства загружаются", async () => {
  let release = () => {};
  const loaded = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.get("*/api/workspaces", async () => {
      await loaded;
      return HttpResponse.json({ workspaces: [design] });
    }),
  );
  renderPage(design.id);

  expect(
    await screen.findByRole("status", { name: "Загрузка пространств" }),
  ).toBeInTheDocument();

  release();

  expect(
    await screen.findByRole("button", { name: "Команда дизайна 2 участника" }),
  ).toBeVisible();
  expect(
    screen.queryByRole("status", { name: "Загрузка пространств" }),
  ).not.toBeInTheDocument();
});

it("на странице без пространства показывает личное", async () => {
  server.use(
    http.get("*/api/workspaces", () =>
      HttpResponse.json({
        workspaces: [team, personal],
      } satisfies GetWorkspacesResponse),
    ),
  );
  renderPage();

  expect(
    await screen.findByRole("button", {
      name: "Личное пространство 1 участник",
    }),
  ).toBeVisible();
});

it("без признака личного пространства показывает первое из списка", async () => {
  server.use(
    http.get("*/api/workspaces", () =>
      HttpResponse.json({
        workspaces: [
          { id: team.id, name: team.name, memberCount: team.memberCount },
          { id: design.id, name: design.name, memberCount: design.memberCount },
        ],
      }),
    ),
  );
  renderPage();

  expect(
    await screen.findByRole("button", {
      name: "Проектная группа 8 участников",
    }),
  ).toBeVisible();
});

it("сообщает о недоступном пространстве и ведёт к своим", async () => {
  renderPage("0b8f2f6c-3f8e-4c41-9a5e-6a3f1c2d4e5f");

  expect(await screen.findByText("Пространство недоступно")).toBeVisible();
  expect(screen.queryByRole("link", { name: "Доски" })).not.toBeInTheDocument();
  await userEvent.click(
    screen.getByRole("button", { name: "Мои пространства" }),
  );
  expect(router.push).toHaveBeenCalledExactlyOnceWith("/w");
});

it("создаёт пространство по введённому названию и выбирает его", async () => {
  const created = { ...design, memberCount: 1 };
  let workspaces: GetWorkspacesResponse["workspaces"] = [team];
  const create = vi.fn<(body: unknown) => void>();
  server.use(
    http.get("*/api/workspaces", () => HttpResponse.json({ workspaces })),
    http.post("*/api/workspaces", async ({ request }) => {
      create(await request.json());
      workspaces = [team, created];
      return HttpResponse.json(
        { id: created.id, name: created.name },
        { status: 201 },
      );
    }),
  );
  renderPage();
  const user = userEvent.setup();
  const switcher = await screen.findByRole("button", {
    name: "Проектная группа 8 участников",
  });
  await user.click(switcher);
  await user.click(
    await screen.findByRole("menuitem", { name: "Создать пространство" }),
  );
  const dialog = within(
    screen.getByRole("dialog", { name: "Новое пространство" }),
  );
  await user.type(
    dialog.getByRole("textbox", { name: "Название" }),
    " Команда дизайна ",
  );
  await user.click(dialog.getByRole("button", { name: "Создать" }));

  await waitFor(() =>
    expect(router.push).toHaveBeenCalledExactlyOnceWith(`/w/${design.id}`),
  );
  expect(create).toHaveBeenCalledExactlyOnceWith({ name: "Команда дизайна" });
  await user.click(switcher);
  expect(
    await screen.findByRole("menuitemradio", {
      name: "Команда дизайна 1 участник",
    }),
  ).toBeVisible();
});

it("не уводит в созданное пространство, если оболочку уже закрыли", async () => {
  let respond!: () => void;
  const responded = new Promise<void>((resolve) => {
    respond = resolve;
  });
  const created = vi.fn<() => void>();
  server.use(
    http.post("*/api/workspaces", async () => {
      await responded;
      created();
      return HttpResponse.json(
        { id: design.id, name: design.name },
        { status: 201 },
      );
    }),
  );
  renderPage();
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole("button", {
      name: "Проектная группа 8 участников",
    }),
  );
  await user.click(
    await screen.findByRole("menuitem", { name: "Создать пространство" }),
  );
  const dialog = within(
    screen.getByRole("dialog", { name: "Новое пространство" }),
  );
  await user.type(
    dialog.getByRole("textbox", { name: "Название" }),
    "Команда дизайна",
  );
  await user.click(dialog.getByRole("button", { name: "Создать" }));

  cleanup();
  respond();

  await waitFor(() => expect(created).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(router.push).not.toHaveBeenCalled();
});

it("выбирает сохранённое пространство, даже если список не перечитался", async () => {
  let created = false;
  server.use(
    http.get("*/api/workspaces", () =>
      created
        ? new HttpResponse(null, { status: 500 })
        : HttpResponse.json({ workspaces: [team] }),
    ),
    http.post("*/api/workspaces", () => {
      created = true;
      return HttpResponse.json(
        { id: design.id, name: "Название с сервера" },
        { status: 201 },
      );
    }),
  );
  renderPage();
  const user = userEvent.setup();
  const switcher = await screen.findByRole("button", {
    name: "Проектная группа 8 участников",
  });
  await user.click(switcher);
  await user.click(
    await screen.findByRole("menuitem", { name: "Создать пространство" }),
  );
  const dialog = within(
    screen.getByRole("dialog", { name: "Новое пространство" }),
  );
  await user.type(
    dialog.getByRole("textbox", { name: "Название" }),
    design.name,
  );
  await user.click(dialog.getByRole("button", { name: "Создать" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Не удалось загрузить пространства",
  );
  expect(
    screen.queryByRole("dialog", { name: "Новое пространство" }),
  ).not.toBeInTheDocument();
  expect(router.push).toHaveBeenCalledExactlyOnceWith(`/w/${design.id}`);
  await user.click(switcher);
  expect(
    await screen.findByRole("menuitemradio", {
      name: "Название с сервера 1 участник",
    }),
  ).toBeVisible();
});

it("в Storybook создаёт пространство без запроса к API", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  const Example = story.component;
  render(<Example />);

  const user = userEvent.setup();
  await user.click(
    await screen.findByRole("button", {
      name: "Проектная группа 8 участников",
    }),
  );
  await user.click(
    await screen.findByRole("menuitem", { name: "Создать пространство" }),
  );
  const dialog = within(
    screen.getByRole("dialog", { name: "Новое пространство" }),
  );
  await user.type(
    dialog.getByRole("textbox", { name: "Название" }),
    design.name,
  );
  await user.click(dialog.getByRole("button", { name: "Создать" }));

  await waitFor(() =>
    expect(router.push).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/^\/w\/[0-9a-f-]{36}$/),
    ),
  );
  await user.click(
    screen.getByRole("button", { name: "Проектная группа 8 участников" }),
  );
  expect(
    await screen.findByRole("menuitemradio", {
      name: "Команда дизайна 1 участник",
    }),
  ).toBeVisible();
  expect(fetch).not.toHaveBeenCalled();
});

it("предлагает заново загрузить пространства после ошибки API", async () => {
  server.use(
    http.get(
      "*/api/workspaces",
      () => new HttpResponse(null, { status: 500 }),
      { once: true },
    ),
  );
  renderPage();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Не удалось загрузить пространства",
  );
  await userEvent.click(
    screen.getByRole("button", { name: "Попробовать снова" }),
  );

  expect(
    await screen.findByRole("button", {
      name: "Проектная группа 8 участников",
    }),
  ).toBeVisible();
});

it("сохраняет введённое название после ошибки создания", async () => {
  const create = vi.fn<() => Response>(
    () => new HttpResponse(null, { status: 500 }),
  );
  server.use(http.post("*/api/workspaces", create));
  renderPage();
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole("button", {
      name: "Проектная группа 8 участников",
    }),
  );
  await user.click(
    await screen.findByRole("menuitem", { name: "Создать пространство" }),
  );
  const dialog = within(
    screen.getByRole("dialog", { name: "Новое пространство" }),
  );
  const submit = dialog.getByRole("button", { name: "Создать" });
  await user.click(submit);
  expect(
    await dialog.findByText("Введите название до 255 символов"),
  ).toBeVisible();
  expect(create).not.toHaveBeenCalled();

  const name = dialog.getByRole("textbox", { name: "Название" });
  await user.type(name, design.name);
  await user.click(submit);
  expect(await dialog.findByRole("alert")).toHaveTextContent(
    "Не удалось создать пространство",
  );
  expect(name).toHaveValue(design.name);
});

it("отправляет один запрос при двух быстрых отправках формы", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  server.use(
    http.post(
      "*/api/workspaces",
      () => new HttpResponse(null, { status: 500 }),
    ),
  );
  renderPage();
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole("button", {
      name: "Проектная группа 8 участников",
    }),
  );
  await user.click(
    await screen.findByRole("menuitem", { name: "Создать пространство" }),
  );
  const input = screen.getByRole<HTMLInputElement>("textbox", {
    name: "Название",
  });
  await user.type(input, design.name);
  const form = input.form;
  if (!form) throw new Error("Поле названия должно быть в форме");

  await act(async () => {
    fireEvent.submit(form);
    fireEvent.submit(form);
  });

  const posts = fetch.mock.calls.filter(
    ([, options]) => options?.method === "POST",
  );
  expect(posts).toHaveLength(1);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Не удалось создать пространство",
  );
});

it("повторяет загрузку пространств после обновления истёкшей сессии", async () => {
  const refresh = vi.fn<() => Response>(
    () => new HttpResponse(null, { status: 204 }),
  );
  server.use(
    http.get(
      "*/api/workspaces",
      () => new HttpResponse(null, { status: 401 }),
      { once: true },
    ),
    http.get(
      "*/api/auth/session",
      () => new HttpResponse(null, { status: 401 }),
    ),
    http.post("*/api/auth/refresh", refresh),
  );
  renderPage();

  expect(
    await screen.findByRole("button", {
      name: "Проектная группа 8 участников",
    }),
  ).toBeVisible();
  expect(refresh).toHaveBeenCalledOnce();
});

it("не сохраняет список предыдущего пользователя при смене аккаунта", async () => {
  const client = renderPage();
  await screen.findByRole("button", {
    name: "Проектная группа 8 участников",
  });
  const reload = vi.fn<() => void>();
  server.use(
    http.get("*/api/workspaces", () => {
      reload();
      return HttpResponse.json({ workspaces: [team] });
    }),
  );
  act(() => {
    client.setQueryData(authSessionQueryOptions().queryKey, {
      ...profile,
      email: "other@example.com",
    });
  });

  await waitFor(() => expect(reload).toHaveBeenCalledOnce());
  await userEvent.click(
    await screen.findByRole("button", {
      name: "Проектная группа 8 участников",
    }),
  );
  expect(
    await screen.findByRole("menuitemradio", {
      name: "Проектная группа 8 участников",
    }),
  ).toBeVisible();
  expect(screen.queryByText("Команда дизайна")).not.toBeInTheDocument();
});
