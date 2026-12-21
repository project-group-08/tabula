import type { WorkspaceMembersResponse } from "@tabula/contracts/http/workspaces";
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

import { ApiRequestError, authSessionQueryOptions } from "@/shared/api";
import { ToastProvider } from "@/shared/ui/toast";

import { WorkspaceSettings } from "./workspace-settings";

const router = vi.hoisted(() => ({
  push: vi.fn<(href: string) => void>(),
  replace: vi.fn<(href: string) => void>(),
}));

const logo = vi.hoisted(() => ({
  upload: vi.fn<(file: File) => Promise<{ logoUrl: string }>>(),
}));

vi.mock("@/shared/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/api")>()),
  uploadWorkspaceLogo: (_client: unknown, _workspaceId: string, file: File) =>
    logo.upload(file),
}));

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => router,
}));

const workspace = {
  id: "8aee5cc0-dedf-4ced-8f91-79c2fd3bbf34",
  name: "Проектная группа",
  memberCount: 2,
  personal: false,
};

function membersWith(role: "owner" | "editor") {
  return {
    members: [
      { userId: 1, username: "Никита", email: "nikita@example.com", role },
    ],
  } satisfies WorkspaceMembersResponse;
}

const server = setupServer(
  http.get("*/api/workspaces", () =>
    HttpResponse.json({ workspaces: [workspace] }),
  ),
  http.get(`*/api/workspaces/${workspace.id}/members`, () =>
    HttpResponse.json(membersWith("owner")),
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
  router.replace.mockClear();
});
afterAll(() => server.close());

function renderSettings() {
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
        <WorkspaceSettings workspaceId={workspace.id} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

it("показывает скелетон, пока настройки загружаются", async () => {
  let release = () => {};
  const loaded = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.get(`*/api/workspaces/${workspace.id}/members`, async () => {
      await loaded;
      return HttpResponse.json(membersWith("owner"));
    }),
  );
  renderSettings();

  expect(
    await screen.findByRole("status", { name: "Загрузка настроек" }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();

  release();

  expect(
    await screen.findByRole("textbox", { name: "Название пространства" }),
  ).toHaveValue(workspace.name);
  expect(
    screen.queryByRole("status", { name: "Загрузка настроек" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByText("Пространство «Проектная группа»"),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Основное" })).toBeInTheDocument();
  expect(
    screen.queryByText(/Без логотипа показываем первую букву названия/),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByText(/Удалить пространство может только владелец/),
  ).not.toBeInTheDocument();
  expect(screen.getByText("Это действие нельзя отменить")).toBeVisible();
});

it("владелец переименовывает пространство", async () => {
  const rename = vi.fn<(body: unknown) => void>();
  server.use(
    http.patch(`*/api/workspaces/${workspace.id}`, async ({ request }) => {
      const body = (await request.json()) as { name: string };
      rename(body);
      return HttpResponse.json({ id: workspace.id, name: body.name });
    }),
  );
  renderSettings();
  const user = userEvent.setup();

  const name = await screen.findByRole("textbox", {
    name: "Название пространства",
  });
  expect(name).toHaveValue(workspace.name);
  await user.clear(name);
  await user.type(name, " Команда ");
  await user.click(screen.getByRole("button", { name: "Сохранить" }));

  expect(await screen.findByText("Название сохранено")).toBeVisible();
  expect(rename).toHaveBeenCalledExactlyOnceWith({ name: "Команда" });
});

function withLogo(initial: string | null) {
  let logoUrl = initial;
  server.use(
    http.get("*/api/workspaces", () =>
      HttpResponse.json({ workspaces: [{ ...workspace, logoUrl }] }),
    ),
  );
  return (next: string | null) => {
    logoUrl = next;
  };
}

it("владелец загружает логотип пространства", async () => {
  const setLogo = withLogo(null);
  const logoUrl = `/api/workspaces/${workspace.id}/logo/5b1f0c7e-2a43-4d8e-9f61-0c2b7a9e4d13`;
  logo.upload.mockImplementation(() => {
    setLogo(logoUrl);
    return Promise.resolve({ logoUrl });
  });
  renderSettings();
  const user = userEvent.setup();

  const remove = await screen.findByRole("button", { name: "Удалить" });
  expect(remove).toBeDisabled();
  const file = new File(["png"], "logo.png", { type: "image/png" });
  await user.upload(screen.getByLabelText("Файл логотипа"), file);

  expect(await screen.findByText("Логотип обновлён")).toBeVisible();
  expect(logo.upload).toHaveBeenCalledExactlyOnceWith(file);
  await waitFor(() => expect(remove).toBeEnabled());
});

it("владелец удаляет логотип пространства", async () => {
  const setLogo = withLogo(
    `/api/workspaces/${workspace.id}/logo/5b1f0c7e-2a43-4d8e-9f61-0c2b7a9e4d13`,
  );
  const removed = vi.fn<() => void>();
  server.use(
    http.delete(`*/api/workspaces/${workspace.id}/logo`, () => {
      removed();
      setLogo(null);
      return new HttpResponse(null, { status: 204 });
    }),
  );
  renderSettings();
  const user = userEvent.setup();

  const remove = await screen.findByRole("button", { name: "Удалить" });
  await waitFor(() => expect(remove).toBeEnabled());
  await user.click(remove);

  expect(await screen.findByText("Логотип удалён")).toBeVisible();
  expect(removed).toHaveBeenCalledOnce();
  await waitFor(() => expect(remove).toBeDisabled());
});

it("не отправляет логотип неподходящего типа или размера", async () => {
  renderSettings();
  const user = userEvent.setup({ applyAccept: false });
  const picker = await screen.findByLabelText("Файл логотипа");

  await user.upload(
    picker,
    new File(["gif"], "logo.gif", { type: "image/gif" }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Подойдёт только PNG или JPG",
  );

  await user.upload(
    picker,
    new File([new Uint8Array(2 * 1024 * 1024 + 1)], "logo.png", {
      type: "image/png",
    }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Файл больше 2 МБ",
  );
  expect(logo.upload).not.toHaveBeenCalled();
});

it("показывает, почему сервер не принял логотип", async () => {
  logo.upload.mockRejectedValue(new ApiRequestError(415));
  renderSettings();
  const user = userEvent.setup();

  await user.upload(
    await screen.findByLabelText("Файл логотипа"),
    new File(["not png"], "logo.png", { type: "image/png" }),
  );

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Подойдёт только PNG или JPG",
  );
});

it("владелец удаляет пространство после подтверждения", async () => {
  const remove = vi.fn<() => void>();
  server.use(
    http.delete(`*/api/workspaces/${workspace.id}`, () => {
      remove();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  renderSettings();
  const user = userEvent.setup();

  await user.click(
    await screen.findByRole("button", { name: "Удалить пространство" }),
  );
  const dialog = within(
    screen.getByRole("dialog", { name: "Удалить «Проектная группа»?" }),
  );
  await user.click(dialog.getByRole("button", { name: "Удалить" }));

  await waitFor(() =>
    expect(router.replace).toHaveBeenCalledExactlyOnceWith("/w"),
  );
  expect(remove).toHaveBeenCalledOnce();
});

it("не даёт менять настройки не владельцу", async () => {
  server.use(
    http.get(`*/api/workspaces/${workspace.id}/members`, () =>
      HttpResponse.json(membersWith("editor")),
    ),
  );
  renderSettings();

  expect(
    await screen.findByText(
      "Менять настройки может только владелец пространства",
    ),
  ).toBeVisible();
  expect(
    screen.getByRole("textbox", { name: "Название пространства" }),
  ).toHaveAttribute("readonly");
  expect(
    screen.queryByRole("button", { name: "Сохранить" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Удалить пространство" }),
  ).not.toBeInTheDocument();
});

it("при сбое загрузки участников не выдаёт владельца за наблюдателя", async () => {
  server.use(
    http.get(
      `*/api/workspaces/${workspace.id}/members`,
      () => new HttpResponse(null, { status: 500 }),
      { once: true },
    ),
  );
  renderSettings();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Не удалось загрузить настройки пространства",
  );
  expect(
    screen.queryByText("Менять настройки может только владелец пространства"),
  ).not.toBeInTheDocument();

  await userEvent.click(
    screen.getByRole("button", { name: "Попробовать снова" }),
  );

  expect(
    await screen.findByRole("button", { name: "Удалить пространство" }),
  ).toBeVisible();
});

it("не даёт переименовать или удалить личное пространство", async () => {
  server.use(
    http.get("*/api/workspaces", () =>
      HttpResponse.json({
        workspaces: [
          { ...workspace, name: "Личное пространство", personal: true },
        ],
      }),
    ),
  );
  renderSettings();

  expect(
    await screen.findByText(
      "Личное пространство нельзя переименовать или удалить",
    ),
  ).toBeVisible();
  expect(
    screen.getByRole("textbox", { name: "Название пространства" }),
  ).toHaveAttribute("readonly");
  expect(
    screen.queryByRole("button", { name: "Сохранить" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Удалить пространство" }),
  ).not.toBeInTheDocument();
});
