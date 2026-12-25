import type { WorkspaceBoardTrash } from "@tabula/contracts/http/boards";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, delay, http } from "msw";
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

import { workspaceKeys } from "@/shared/api";
import { ToastProvider } from "@/shared/ui/toast";

import { TrashList } from "./trash-list";

const workspaceId = "8aee5cc0-dedf-4ced-8f91-79c2fd3bbf34";
const archived = {
  id: "0b8f2f6c-3f8e-4c41-9a5e-6a3f1c2d4e5f",
  title: "Архивная доска",
  deletedAt: "2026-12-09T10:00:00.000Z",
};

let trash: WorkspaceBoardTrash["boards"] = [archived];
const server = setupServer(
  http.get(`*/api/workspaces/${workspaceId}/boards/trash`, () =>
    HttpResponse.json({ boards: trash } satisfies WorkspaceBoardTrash),
  ),
);

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
beforeEach(() => {
  trash = [archived];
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

function renderTrash(
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <TrashList workspaceId={workspaceId} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

it("показывает удалённые доски без колонки удалившего", async () => {
  renderTrash();

  expect(await screen.findByText("Архивная доска")).toBeVisible();
  expect(screen.getByText("Удалена")).toBeInTheDocument();
  expect(screen.queryByText("Удалил")).not.toBeInTheDocument();
  expect(
    screen.queryByText("Удалённые доски можно восстановить"),
  ).not.toBeInTheDocument();
});

it("показывает скелетон строк, пока корзина загружается", async () => {
  let release = () => {};
  const loaded = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.get(`*/api/workspaces/${workspaceId}/boards/trash`, async () => {
      await loaded;
      return HttpResponse.json({ boards: trash } satisfies WorkspaceBoardTrash);
    }),
  );
  renderTrash();

  expect(
    await screen.findByRole("status", { name: "Загрузка корзины" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("region", { name: "Удалённые доски" }),
  ).toHaveAttribute("aria-busy", "true");

  release();

  expect(await screen.findByText("Архивная доска")).toBeVisible();
  expect(
    screen.queryByRole("status", { name: "Загрузка корзины" }),
  ).not.toBeInTheDocument();
});

it("восстанавливает доску и убирает её из корзины", async () => {
  const restore = vi.fn<() => void>();
  server.use(
    http.post(`*/api/boards/${archived.id}/restore`, () => {
      restore();
      trash = [];
      return HttpResponse.json({
        id: archived.id,
        workspaceId,
        title: archived.title,
        role: "owner",
        updatedAt: archived.deletedAt,
      });
    }),
  );
  renderTrash();

  await userEvent.click(
    await screen.findByRole("button", {
      name: "Восстановить «Архивная доска»",
    }),
  );

  expect(
    await screen.findByText("«Архивная доска» восстановлена"),
  ).toBeVisible();
  expect(
    await screen.findByRole("heading", { name: "Корзина пуста" }),
  ).toBeVisible();
  expect(restore).toHaveBeenCalledOnce();
});

it("объясняет, что восстановить может только владелец", async () => {
  server.use(
    http.post(
      `*/api/boards/${archived.id}/restore`,
      () => new HttpResponse(null, { status: 403 }),
    ),
  );
  renderTrash();

  await userEvent.click(
    await screen.findByRole("button", {
      name: "Восстановить «Архивная доска»",
    }),
  );

  expect(
    await screen.findByText("Восстановить доску может только её владелец"),
  ).toBeVisible();
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Восстановить «Архивная доска»" }),
    ).toBeEnabled(),
  );
});

it("удаляет доску навсегда только после подтверждения", async () => {
  const remove = vi.fn<() => void>();
  server.use(
    http.delete(`*/api/boards/${archived.id}/permanent`, () => {
      remove();
      trash = [];
      return new HttpResponse(null, { status: 204 });
    }),
  );
  renderTrash();
  const user = userEvent.setup();

  await user.click(
    await screen.findByRole("button", {
      name: "Удалить «Архивная доска» навсегда",
    }),
  );
  const dialog = within(
    screen.getByRole("dialog", { name: "Удалить «Архивная доска» навсегда?" }),
  );
  expect(remove).not.toHaveBeenCalled();
  await user.click(dialog.getByRole("button", { name: "Удалить навсегда" }));

  expect(
    await screen.findByText("«Архивная доска» удалена навсегда"),
  ).toBeVisible();
  expect(
    await screen.findByRole("heading", { name: "Корзина пуста" }),
  ).toBeVisible();
  expect(
    screen.queryByRole("dialog", {
      name: "Удалить «Архивная доска» навсегда?",
    }),
  ).not.toBeInTheDocument();
  expect(remove).toHaveBeenCalledOnce();
});

it("не удаляет доску, если удаление отменили", async () => {
  const remove = vi.fn<() => void>();
  server.use(
    http.delete(`*/api/boards/${archived.id}/permanent`, () => {
      remove();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  renderTrash();
  const user = userEvent.setup();

  await user.click(
    await screen.findByRole("button", {
      name: "Удалить «Архивная доска» навсегда",
    }),
  );
  await user.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "Отмена" }),
  );

  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  expect(screen.getByText("Архивная доска")).toBeVisible();
  expect(remove).not.toHaveBeenCalled();
});

it("объясняет в окне, что удалить навсегда может только владелец", async () => {
  server.use(
    http.delete(
      `*/api/boards/${archived.id}/permanent`,
      () => new HttpResponse(null, { status: 403 }),
    ),
  );
  renderTrash();
  const user = userEvent.setup();

  await user.click(
    await screen.findByRole("button", {
      name: "Удалить «Архивная доска» навсегда",
    }),
  );
  const dialog = within(screen.getByRole("dialog"));
  await user.click(dialog.getByRole("button", { name: "Удалить навсегда" }));

  expect(await dialog.findByRole("alert")).toHaveTextContent(
    "Удалить доску навсегда может только её владелец",
  );
  expect(screen.getByText("Архивная доска")).toBeInTheDocument();
});

it("на 404 подтверждает удаление, только если доски уже нет в корзине", async () => {
  server.use(
    http.delete(`*/api/boards/${archived.id}/permanent`, () => {
      trash = [];
      return new HttpResponse(null, { status: 404 });
    }),
  );
  renderTrash();
  const user = userEvent.setup();

  await user.click(
    await screen.findByRole("button", {
      name: "Удалить «Архивная доска» навсегда",
    }),
  );
  await user.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "Удалить навсегда",
    }),
  );

  expect(
    await screen.findByText("«Архивная доска» удалена навсегда"),
  ).toBeVisible();
});

it("на 404 не верит загрузке корзины, начатой до удаления", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  server.use(
    http.delete(`*/api/boards/${archived.id}/permanent`, async () => {
      const boards = trash;
      let started!: () => void;
      const loading = new Promise<void>((resolve) => {
        started = resolve;
      });
      server.use(
        http.get(
          `*/api/workspaces/${workspaceId}/boards/trash`,
          async () => {
            started();
            await delay(200);
            return HttpResponse.json({ boards });
          },
          { once: true },
        ),
      );
      void client.refetchQueries({
        queryKey: workspaceKeys.trash(workspaceId),
      });
      await loading;
      trash = [];
      return new HttpResponse(null, { status: 404 });
    }),
  );
  renderTrash(client);
  const user = userEvent.setup();

  await user.click(
    await screen.findByRole("button", {
      name: "Удалить «Архивная доска» навсегда",
    }),
  );
  await user.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "Удалить навсегда",
    }),
  );

  expect(
    await screen.findByText("«Архивная доска» удалена навсегда"),
  ).toBeVisible();
});

it("не сообщает об удалении, если на 404 доска осталась в корзине", async () => {
  server.use(
    http.delete(
      `*/api/boards/${archived.id}/permanent`,
      () => new HttpResponse(null, { status: 404 }),
    ),
  );
  renderTrash();
  const user = userEvent.setup();

  await user.click(
    await screen.findByRole("button", {
      name: "Удалить «Архивная доска» навсегда",
    }),
  );
  const dialog = within(screen.getByRole("dialog"));
  await user.click(dialog.getByRole("button", { name: "Удалить навсегда" }));

  expect(await dialog.findByRole("alert")).toHaveTextContent(
    "Доска недоступна: возможно, у вас больше нет к ней доступа",
  );
  expect(
    screen.queryByText("«Архивная доска» удалена навсегда"),
  ).not.toBeInTheDocument();
});

it("предлагает повторить загрузку после ошибки", async () => {
  server.use(
    http.get(
      `*/api/workspaces/${workspaceId}/boards/trash`,
      () => new HttpResponse(null, { status: 403 }),
      { once: true },
    ),
  );
  renderTrash();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Не удалось загрузить корзину",
  );
  await userEvent.click(
    screen.getByRole("button", { name: "Попробовать снова" }),
  );
  expect(await screen.findByText("Архивная доска")).toBeVisible();
});
