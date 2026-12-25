import type {
  BoardListItem,
  BoardListPage,
} from "@tabula/contracts/http/boards";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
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
import { ToastProvider } from "@/shared/ui/toast";

import { WorkspaceBoards } from "./workspace-boards";

const router = vi.hoisted(() => ({
  push: vi.fn<(href: string) => void>(),
  replace: vi.fn<(href: string) => void>(),
}));

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => router,
}));

const workspaceId = "8aee5cc0-dedf-4ced-8f91-79c2fd3bbf34";
const author = { id: 1, name: "Никита" };

function board(
  id: string,
  title: string,
  role: BoardListItem["role"] = "owner",
): BoardListItem {
  return {
    id,
    workspaceId,
    title,
    role,
    updatedAt: "2026-12-05T09:00:00.000Z",
    createdAt: "2026-12-01T09:00:00.000Z",
    createdBy: author,
  };
}

const retro = board("0b8f2f6c-3f8e-4c41-9a5e-6a3f1c2d4e5f", "Ретро спринта");
const plan = board(
  "97c64a2d-c26a-4f4a-9bcb-68f822dd1a45",
  "План релиза",
  "viewer",
);

const listRequests: URL[] = [];
const server = setupServer(
  http.get(`*/api/workspaces/${workspaceId}/boards`, ({ request }) => {
    listRequests.push(new URL(request.url));
    return HttpResponse.json({
      items: [retro, plan],
      nextCursor: null,
    } satisfies BoardListPage);
  }),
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
  listRequests.length = 0;
  router.push.mockClear();
});
afterAll(() => server.close());

function renderBoards() {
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
      <ToastProvider>
        <WorkspaceBoards workspaceId={workspaceId} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

async function openMenu(title: string) {
  await userEvent.click(
    await screen.findByRole("button", { name: `Действия с доской ${title}` }),
  );
}

it("показывает доски пространства со ссылками на них", async () => {
  renderBoards();

  const card = await screen.findByRole("link", { name: /Ретро спринта/ });
  expect(card).toHaveAttribute("href", `/b/${retro.id}`);
  expect(card).toHaveTextContent("Изменена");
  expect(screen.getByRole("link", { name: /План релиза/ })).toBeVisible();
  expect(listRequests[0]?.searchParams.toString()).toBe(
    "filter=all&sort=updated&changed=any",
  );
});

it("показывает фильтры как в дизайне", async () => {
  renderBoards();
  await screen.findByRole("link", { name: /Ретро спринта/ });

  expect(screen.getByRole("searchbox")).toHaveAttribute(
    "placeholder",
    "Поиск досок",
  );
  expect(screen.getByRole("button", { name: "Владелец: все" })).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Изменены: за всё время" }),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "Сначала новые" })).toBeVisible();
});

it("показывает скелетоны карточек, пока доски загружаются", async () => {
  let release = () => {};
  const loaded = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.get(`*/api/workspaces/${workspaceId}/boards`, async () => {
      await loaded;
      return HttpResponse.json({
        items: [retro],
        nextCursor: null,
      } satisfies BoardListPage);
    }),
  );
  renderBoards();

  expect(
    await screen.findAllByRole("status", { name: "Загрузка доски" }),
  ).toHaveLength(8);
  expect(
    screen.getByRole("region", { name: "Доски пространства" }),
  ).toHaveAttribute("aria-busy", "true");

  release();

  expect(
    await screen.findByRole("link", { name: /Ретро спринта/ }),
  ).toBeVisible();
  expect(
    screen.queryByRole("status", { name: "Загрузка доски" }),
  ).not.toBeInTheDocument();
});

it("передаёт поиск, фильтр и сортировку в запрос", async () => {
  renderBoards();
  const user = userEvent.setup();
  await screen.findByRole("link", { name: /Ретро спринта/ });

  await user.click(screen.getByRole("button", { name: /Владелец: все/ }));
  await user.click(await screen.findByRole("menuitemradio", { name: "Я" }));
  await user.click(
    screen.getByRole("button", { name: "Изменены: за всё время" }),
  );
  await user.click(
    await screen.findByRole("menuitemradio", { name: "За неделю" }),
  );
  expect(
    screen.getByRole("button", { name: "Изменены: за неделю" }),
  ).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Сначала новые" }));
  await user.click(
    await screen.findByRole("menuitemradio", { name: "По названию" }),
  );
  await user.type(screen.getByRole("searchbox"), " ретро ");

  await waitFor(() =>
    expect(listRequests.at(-1)?.searchParams.toString()).toBe(
      "filter=mine&sort=title&changed=week&q=%D1%80%D0%B5%D1%82%D1%80%D0%BE",
    ),
  );
});

it("догружает следующую страницу по курсору", async () => {
  server.use(
    http.get(`*/api/workspaces/${workspaceId}/boards`, ({ request }) => {
      const url = new URL(request.url);
      listRequests.push(url);
      return HttpResponse.json(
        url.searchParams.get("cursor") === retro.id
          ? { items: [plan], nextCursor: null }
          : { items: [retro], nextCursor: retro.id },
      );
    }),
  );
  renderBoards();

  await userEvent.click(
    await screen.findByRole("button", { name: "Показать ещё" }),
  );

  expect(
    await screen.findByRole("link", { name: /План релиза/ }),
  ).toBeVisible();
  expect(screen.getByRole("link", { name: /Ретро спринта/ })).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Показать ещё" }),
  ).not.toBeInTheDocument();
});

it("создаёт доску без названия и открывает её", async () => {
  const create = vi.fn<(body: unknown) => void>();
  server.use(
    http.get(`*/api/workspaces/${workspaceId}/boards`, () =>
      HttpResponse.json({ items: [], nextCursor: null }),
    ),
    http.post(`*/api/workspaces/${workspaceId}/boards`, async ({ request }) => {
      const body = (await request.json()) as { id: string; title: string };
      create(body);
      return HttpResponse.json(
        { ...board(body.id, body.title), updatedAt: retro.updatedAt },
        { status: 201 },
      );
    }),
  );
  renderBoards();

  const empty = await screen.findByRole("heading", { name: "Досок пока нет" });
  const section = empty.closest("section");
  if (!section) throw new Error("Пустое состояние должно быть секцией");
  expect(screen.getAllByRole("button", { name: "Создать доску" })).toHaveLength(
    1,
  );
  expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  await userEvent.click(
    within(section).getByRole("button", { name: "Создать доску" }),
  );

  await waitFor(() => expect(router.push).toHaveBeenCalledOnce());
  const [body] = create.mock.calls[0] ?? [];
  expect(body).toEqual({ id: expect.any(String), title: "Без названия" });
  expect(router.push).toHaveBeenCalledWith(`/b/${(body as { id: string }).id}`);
});

it("переименовывает доску и перечитывает список", async () => {
  const rename = vi.fn<(body: unknown) => void>();
  server.use(
    http.patch(`*/api/boards/${retro.id}`, async ({ request }) => {
      const body = (await request.json()) as { title: string };
      rename(body);
      return HttpResponse.json({
        id: retro.id,
        workspaceId,
        title: body.title,
        role: "owner",
        updatedAt: retro.updatedAt,
      });
    }),
  );
  renderBoards();
  const user = userEvent.setup();

  await openMenu("Ретро спринта");
  await user.click(
    await screen.findByRole("menuitem", { name: "Переименовать" }),
  );
  const dialog = within(
    screen.getByRole("dialog", { name: "Переименовать доску" }),
  );
  const input = dialog.getByRole("textbox", { name: "Название" });
  await user.clear(input);
  await user.type(input, "Ретро 43");
  await user.click(dialog.getByRole("button", { name: "Сохранить" }));

  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "Переименовать доску" }),
    ).not.toBeInTheDocument(),
  );
  expect(rename).toHaveBeenCalledExactlyOnceWith({ title: "Ретро 43" });
  expect(listRequests).toHaveLength(2);
});

it.each(["editor", "viewer"] as const)(
  "не открывает переименование, если роль %s",
  async (role) => {
    server.use(
      http.get(`*/api/workspaces/${workspaceId}/boards`, () =>
        HttpResponse.json({
          items: [board(plan.id, plan.title, role)],
          nextCursor: null,
        } satisfies BoardListPage),
      ),
    );
    renderBoards();

    await openMenu("План релиза");
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "Переименовать" }),
    );

    expect(
      await screen.findByText("Переименовать доску может только её владелец"),
    ).toBeVisible();
    expect(
      screen.queryByRole("dialog", { name: "Переименовать доску" }),
    ).not.toBeInTheDocument();
  },
);

it("оставляет поиск и фильтры, когда запрос досок упал", async () => {
  server.use(
    http.get(`*/api/workspaces/${workspaceId}/boards`, ({ request }) =>
      new URL(request.url).searchParams.has("q")
        ? new HttpResponse(null, { status: 400 })
        : HttpResponse.json({ items: [retro], nextCursor: null }),
    ),
  );
  renderBoards();
  const user = userEvent.setup();
  await screen.findByRole("link", { name: /Ретро спринта/ });

  await user.type(screen.getByRole("searchbox"), "сбой");

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Не удалось загрузить доски",
  );
  expect(screen.getByRole("searchbox")).toHaveFocus();
  await user.clear(screen.getByRole("searchbox"));

  expect(
    await screen.findByRole("link", { name: /Ретро спринта/ }),
  ).toBeVisible();
});

it("не даёт ввести в поиск больше символов, чем принимает сервер", async () => {
  renderBoards();

  expect(await screen.findByRole("searchbox")).toHaveAttribute(
    "maxLength",
    "255",
  );
});

it("копирует доску", async () => {
  const copy = vi.fn<(body: unknown) => void>();
  server.use(
    http.post(`*/api/boards/${retro.id}/copy`, async ({ request }) => {
      const body = (await request.json()) as { id: string };
      copy(body);
      return HttpResponse.json(
        {
          id: body.id,
          workspaceId,
          title: "Ретро спринта (копия)",
          role: "owner",
          updatedAt: retro.updatedAt,
        },
        { status: 201 },
      );
    }),
  );
  renderBoards();

  await openMenu("Ретро спринта");
  await userEvent.click(
    await screen.findByRole("menuitem", { name: "Копировать" }),
  );

  expect(
    await screen.findByText("Создана «Ретро спринта (копия)»"),
  ).toBeVisible();
  expect(copy).toHaveBeenCalledExactlyOnceWith({ id: expect.any(String) });
});

it("удаляет свою доску в корзину и возвращает её из уведомления", async () => {
  const remove = vi.fn<() => void>();
  const restore = vi.fn<() => void>();
  server.use(
    http.delete(`*/api/boards/${retro.id}`, () => {
      remove();
      return new HttpResponse(null, { status: 204 });
    }),
    http.post(`*/api/boards/${retro.id}/restore`, () => {
      restore();
      return HttpResponse.json({
        id: retro.id,
        workspaceId,
        title: retro.title,
        role: "owner",
        updatedAt: retro.updatedAt,
      });
    }),
  );
  renderBoards();
  const user = userEvent.setup();

  await openMenu("Ретро спринта");
  await user.click(await screen.findByRole("menuitem", { name: "Удалить" }));
  expect(await screen.findByText("«Ретро спринта» в корзине")).toBeVisible();
  expect(remove).toHaveBeenCalledOnce();

  await user.click(screen.getByRole("button", { name: "Вернуть" }));
  await waitFor(() => expect(restore).toHaveBeenCalledOnce());
});

it("не отправляет удаление чужой доски", async () => {
  const remove = vi.fn<() => void>();
  server.use(
    http.delete(`*/api/boards/${plan.id}`, () => {
      remove();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  renderBoards();

  await openMenu("План релиза");
  await userEvent.click(
    await screen.findByRole("menuitem", { name: "Удалить" }),
  );

  expect(
    await screen.findByText("Удалить доску может только её владелец"),
  ).toBeVisible();
  expect(remove).not.toHaveBeenCalled();
});

it("показывает пустой результат поиска и не прячет фильтры", async () => {
  server.use(
    http.get(`*/api/workspaces/${workspaceId}/boards`, ({ request }) =>
      HttpResponse.json(
        new URL(request.url).searchParams.has("q")
          ? { items: [], nextCursor: null }
          : { items: [retro], nextCursor: null },
      ),
    ),
  );
  renderBoards();
  await screen.findByRole("link", { name: /Ретро спринта/ });

  await userEvent.type(screen.getByRole("searchbox"), "нет такой");

  expect(
    await screen.findByRole("heading", { name: "Ничего не найдено" }),
  ).toBeVisible();
  expect(screen.getByRole("searchbox")).toHaveValue("нет такой");
});

it("без досок за выбранный срок показывает пустой результат, а не первое создание", async () => {
  server.use(
    http.get(`*/api/workspaces/${workspaceId}/boards`, ({ request }) =>
      HttpResponse.json(
        new URL(request.url).searchParams.get("changed") === "day"
          ? { items: [], nextCursor: null }
          : { items: [retro], nextCursor: null },
      ),
    ),
  );
  renderBoards();
  const user = userEvent.setup();
  await screen.findByRole("link", { name: /Ретро спринта/ });

  await user.click(
    screen.getByRole("button", { name: "Изменены: за всё время" }),
  );
  await user.click(
    await screen.findByRole("menuitemradio", { name: "За сутки" }),
  );

  expect(
    await screen.findByRole("heading", { name: "Ничего не найдено" }),
  ).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Изменены: за сутки" }),
  ).toBeVisible();
});

it("сообщает о недоступном пространстве", async () => {
  server.use(
    http.get(
      `*/api/workspaces/${workspaceId}/boards`,
      () => new HttpResponse(null, { status: 404 }),
    ),
  );
  renderBoards();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Пространство не найдено или у вас нет к нему доступа",
  );
});
