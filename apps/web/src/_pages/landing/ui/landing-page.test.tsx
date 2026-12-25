import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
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

import { LandingPage } from "./landing-page";

it.each(["light", "dark"] as const)(
  "рендерит оба варианта изображения при теме %s",
  (theme) => {
    document.documentElement.setAttribute("data-theme", theme);

    render(
      <QueryClientProvider client={new QueryClient()}>
        <LandingPage />
      </QueryClientProvider>,
    );

    const images = screen.getAllByRole("img", {
      name: "Пример доски Tabula",
    });

    expect(images).toHaveLength(2);
    expect(images[0]?.getAttribute("src")).toContain(
      "url=%2Fimages%2Fpreview.png",
    );
    expect(images[0]).toHaveClass("dark:hidden");

    expect(images[1]?.getAttribute("src")).toContain(
      "url=%2Fimages%2Fpreview-dark.png",
    );
    expect(images[1]).toHaveClass("hidden", "dark:block");
  },
);

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const receivedEmails: string[] = [];
const server = setupServer(
  http.post("*/api/auth/email-link", async ({ request }) => {
    const body = await request.json();
    if (
      body &&
      typeof body === "object" &&
      "email" in body &&
      typeof body.email === "string"
    ) {
      receivedEmails.push(body.email);
    }
    return new HttpResponse(null, { status: 204 });
  }),
);

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
beforeEach(() => {
  const httpFetch = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    (input: Parameters<typeof fetch>[0], init?: RequestInit) =>
      httpFetch(
        typeof input === "string"
          ? new URL(input, window.location.origin)
          : input,
        init,
      ),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  receivedEmails.splice(0);
  window.history.replaceState(null, "", "/");
  server.resetHandlers();
});
afterAll(() => server.close());

it("закрепляет блок FAQ сверху при изменении высоты ответа", () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LandingPage />
    </QueryClientProvider>,
  );

  const faq = screen.getByRole("button", {
    name: "Можно ли перенести доски из другого сервиса?",
  });
  const section = faq.closest("#faq");
  expect(section?.querySelector(".border-y")).toHaveClass("self-start");
});

it("запрашивает, повторно отправляет ссылку и позволяет исправить почту", async () => {
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LandingPage />
    </QueryClientProvider>,
  );

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  const login = screen.getByRole("link", { name: "Войти" });
  expect(login).toHaveAttribute("href", "/?auth=login");
  await user.click(login);
  const dialog = await screen.findByRole("dialog", { name: "Вход" });
  expect(within(dialog).getByRole("button", { name: "Закрыть" })).toBeVisible();
  await user.keyboard("{Escape}");
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );

  const start = screen.getByRole("link", { name: "Начать" });
  expect(start).toHaveAttribute("href", "/?auth=register");
  await user.click(start);
  const initialForm = await screen.findByRole("dialog", {
    name: "Регистрация",
  });
  await user.click(within(initialForm).getByRole("button", { name: "Войти" }));
  const loginForm = await screen.findByRole("dialog", { name: "Вход" });
  await user.click(
    within(loginForm).getByRole("button", { name: "Зарегистрироваться" }),
  );
  const form = await screen.findByRole("dialog", { name: "Регистрация" });
  await user.type(within(form).getByLabelText("Почта"), "user@example.test");
  await user.click(
    within(form).getByRole("button", { name: "Создать аккаунт" }),
  );

  const confirmed = await screen.findByRole("dialog", {
    name: "Проверьте почту",
  });
  expect(within(confirmed).getByText("user@example.test")).toBeInTheDocument();
  await user.click(
    within(confirmed).getByRole("button", { name: "Отправить ссылку снова" }),
  );
  await screen.findByText("Ссылка отправлена повторно");
  expect(receivedEmails).toEqual(["user@example.test", "user@example.test"]);

  await user.click(within(confirmed).getByRole("button", { name: "Изменить" }));
  expect(await screen.findByLabelText("Почта")).toHaveValue(
    "user@example.test",
  );
});

it.each([
  { mode: "login", title: "Вход" },
  { mode: "register", title: "Регистрация" },
])("открывает режим $mode на главной по ссылке", async ({ mode, title }) => {
  const user = userEvent.setup();
  window.history.replaceState(null, "", `/?from=link&auth=${mode}#features`);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LandingPage />
    </QueryClientProvider>,
  );

  expect(await screen.findByRole("dialog", { name: title })).toBeVisible();
  expect(
    window.location.pathname + window.location.search + window.location.hash,
  ).toBe("/?from=link#features");
  await user.keyboard("{Escape}");
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
});
