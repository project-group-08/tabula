import type { AuthSession } from "@tabula/contracts/http/auth";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { setupServer } from "msw/node";
import { useState } from "react";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from "vitest";

import { AuthConfirmPage } from "@/_pages/auth-confirm";
import { WorkspacesPage } from "@/_pages/workspaces";
import { authSessionQueryOptions } from "@/shared/api";

import { ProtectedLayout } from "./protected-layout";
import { WorkspaceLayout } from "./workspace-layout";

const replace = vi.hoisted(() => vi.fn<(href: string) => void>());
const router = { replace };
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => router,
  usePathname: () => window.location.pathname,
  useParams: () => ({}),
  useSelectedLayoutSegments: () => [],
}));

const profile = {
  username: "Никита",
  needsProfile: false,
  email: "nikita@example.com",
} satisfies AuthSession;
const incompleteProfile = {
  ...profile,
  username: null,
  needsProfile: true,
} satisfies AuthSession;
const requests: string[] = [];
const server = setupServer(
  http.get("*/api/workspaces", () => HttpResponse.json({ workspaces: [] })),
  http.get("*/api/auth/session", () => HttpResponse.json(profile)),
  http.patch("*/api/auth/profile", () =>
    HttpResponse.json({
      username: "Никита",
      needsProfile: false,
      email: "nikita@example.com",
    }),
  ),
  http.post("*/api/auth/email-link/verify", () => HttpResponse.json(profile)),
);

beforeAll(() => {
  server.listen({ onUnhandledFrame: "error" });
  server.events.on("request:start", ({ request }) => {
    const path = new URL(request.url).pathname;
    if (path.startsWith("/api/auth/")) requests.push(path);
  });
});
afterAll(() => server.close());
beforeEach(() => {
  window.history.replaceState(null, "", "/w");
  window.localStorage.clear();
  const fetch = globalThis.fetch;
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) =>
    fetch(new URL(input, window.location.origin), init),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  server.resetHandlers();
  replace.mockReset();
  requests.length = 0;
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

function renderProtected(client = new QueryClient()) {
  const view = render(
    <QueryClientProvider client={client}>
      <ProtectedLayout>
        <WorkspaceLayout>
          <WorkspacesPage />
        </WorkspaceLayout>
      </ProtectedLayout>
    </QueryClientProvider>,
  );
  return { ...view, client };
}

function unauthorizedResponse() {
  return new HttpResponse(null, { status: 401 });
}

it.each(["загрузке", "создании"])(
  "возвращает ко входу после итогового 401 при %s пространства",
  async (action) => {
    let expired = false;
    const expireSession = () => {
      expired = true;
      return unauthorizedResponse();
    };
    server.use(
      http.get("*/api/auth/session", () =>
        expired ? unauthorizedResponse() : HttpResponse.json(profile),
      ),
      http.post("*/api/auth/refresh", unauthorizedResponse),
      http.get("*/api/workspaces", () =>
        action === "загрузке"
          ? expireSession()
          : HttpResponse.json({
              workspaces: [
                {
                  id: "5d2a9c1e-7b3f-4e8a-9c6d-2f1e0a3b4c5d",
                  name: "Личное пространство",
                  memberCount: 1,
                  personal: true,
                },
              ],
            }),
      ),
      http.post("*/api/workspaces", expireSession),
    );
    renderProtected();
    if (action === "создании") {
      const user = userEvent.setup();
      await user.click(
        await screen.findByRole("button", {
          name: "Личное пространство 1 участник",
        }),
      );
      await user.click(
        await screen.findByRole("menuitem", { name: "Создать пространство" }),
      );
      await user.type(
        screen.getByRole("textbox", { name: "Название" }),
        "Команда дизайна",
      );
      await user.click(screen.getByRole("button", { name: "Создать" }));
    }

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/?auth=login"));
    expect(
      screen.queryByRole("complementary", { name: "Рабочее пространство" }),
    ).not.toBeInTheDocument();
  },
);

function holdSession(
  respond: () => Response = () => HttpResponse.json(profile),
) {
  let release = () => {};
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.get("*/api/auth/session", async () => {
      await ready;
      return respond();
    }),
  );
  return release;
}

async function settleSessionWithFakeTimers(client: QueryClient) {
  await act(async () => {
    await vi.waitFor(() => expect(client.isFetching()).toBe(0), {
      interval: 1,
    });
    await vi.advanceTimersByTimeAsync(1);
  });
}

function returnToVisibleTab() {
  const visibility = vi.spyOn(document, "visibilityState", "get");
  visibility.mockReturnValue("hidden");
  window.dispatchEvent(new Event("visibilitychange"));
  visibility.mockReturnValue("visible");
  window.dispatchEvent(new Event("visibilitychange"));
}

function StatefulPage() {
  const [count, setCount] = useState(0);
  return <button onClick={() => setCount(count + 1)}>Счётчик: {count}</button>;
}

it("сохраняет введённое имя при фоновой проверке сессии", async () => {
  server.use(
    http.get("*/api/auth/session", () => HttpResponse.json(incompleteProfile)),
  );
  const { client } = renderProtected();
  const user = userEvent.setup();
  const name = await screen.findByRole("textbox", { name: "Имя" });
  await user.type(name, "Черновик");

  let release = () => {};
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.get("*/api/auth/session", async () => {
      await ready;
      return HttpResponse.json(incompleteProfile);
    }),
  );
  act(returnToVisibleTab);
  await waitFor(() => expect(requests).toHaveLength(2));
  expect(screen.getByRole("textbox", { name: "Имя" })).toBe(name);
  expect(name).toHaveValue("Черновик");

  await act(async () => release());
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(name).toHaveValue("Черновик");
  expect(screen.getByRole("textbox", { name: "Имя" })).toBe(name);
});

it("сохраняет состояние открытой страницы при фоновой проверке", async () => {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <ProtectedLayout>
        <StatefulPage />
      </ProtectedLayout>
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Счётчик: 0" }));
  const button = screen.getByRole("button", { name: "Счётчик: 1" });
  const release = holdSession();

  act(returnToVisibleTab);
  await waitFor(() => expect(requests).toHaveLength(2));
  expect(screen.getByRole("button", { name: "Счётчик: 1" })).toBe(button);

  await act(async () => release());
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(screen.getByRole("button", { name: "Счётчик: 1" })).toBe(button);
});

it("закрывает открытую страницу после итогового 401 фоновой проверки", async () => {
  const { client } = renderProtected();
  expect(
    await screen.findByRole("complementary", { name: "Рабочее пространство" }),
  ).toBeVisible();
  let release = () => {};
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.get("*/api/auth/session", async () => {
      await ready;
      return new HttpResponse(null, { status: 401 });
    }),
    http.post(
      "*/api/auth/refresh",
      () => new HttpResponse(null, { status: 401 }),
    ),
  );
  act(returnToVisibleTab);
  await waitFor(() => expect(client.isFetching()).toBe(1));
  expect(
    screen.getByRole("complementary", { name: "Рабочее пространство" }),
  ).toBeVisible();
  await act(async () => release());
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/?auth=login"));
  expect(
    screen.queryByRole("complementary", { name: "Рабочее пространство" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("status")).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Войти" })).not.toBeInTheDocument();
  expect(requests).toEqual([
    "/api/auth/session",
    "/api/auth/session",
    "/api/auth/session",
    "/api/auth/refresh",
  ]);
});

it.each([200, 401])(
  "при смене pathname проверяет сессию в фоне и не прячет страницу, ответ %i",
  async (status) => {
    const client = new QueryClient();
    const content = (name: string) => (
      <QueryClientProvider client={client}>
        <ProtectedLayout>
          <p>{name}</p>
        </ProtectedLayout>
      </QueryClientProvider>
    );
    const view = render(content("Старая страница"));
    const page = await screen.findByText("Старая страница");
    server.use(http.post("*/api/auth/refresh", unauthorizedResponse));
    const release = holdSession(
      status === 401 ? unauthorizedResponse : undefined,
    );

    try {
      window.history.replaceState(null, "", "/another-protected-path");
      view.rerender(content("Новая страница"));
      await waitFor(() => expect(requests).toHaveLength(2));
      expect(screen.getByText("Новая страница")).toBe(page);
      expect(page).toBeVisible();
      expect(screen.queryByRole("status")).not.toBeInTheDocument();
      expect(replace).not.toHaveBeenCalled();
    } finally {
      await act(async () => release());
    }

    await waitFor(() => {
      expect(screen.queryAllByText("Новая страница")).toHaveLength(
        status === 200 ? 1 : 0,
      );
      expect(replace.mock.calls).toEqual(
        status === 401 ? [["/?auth=login"]] : [],
      );
    });
  },
);

it.each(["network", "server"])(
  "после фоновой ошибки %s закрывает страницу и повторяет проверку без редиректа",
  async (kind) => {
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <ProtectedLayout>
          <StatefulPage />
        </ProtectedLayout>
      </QueryClientProvider>,
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Счётчик: 0" }));
    server.use(
      http.get("*/api/auth/session", () =>
        kind === "network"
          ? HttpResponse.error()
          : new HttpResponse(null, { status: 500 }),
      ),
    );
    act(returnToVisibleTab);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Не удалось загрузить профиль.",
    );
    expect(screen.queryByText("Счётчик: 1")).not.toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();

    const release = holdSession();
    await user.click(screen.getByRole("button", { name: "Попробовать снова" }));
    expect(screen.getByRole("status")).toBeInTheDocument();
    release();
    expect(
      await screen.findByRole("button", { name: "Счётчик: 0" }),
    ).toBeVisible();
    expect(replace).not.toHaveBeenCalled();
  },
);

it("показывает загрузку без содержимого защищённой страницы", async () => {
  const release = holdSession();
  renderProtected();

  expect(screen.getByRole("status")).toBeInTheDocument();
  expect(screen.queryByRole("heading")).not.toBeInTheDocument();

  release();
  expect(
    await screen.findByRole("complementary", { name: "Рабочее пространство" }),
  ).toBeVisible();
});

it("показывает доступный индикатор только после задержки", () => {
  const release = holdSession();
  vi.useFakeTimers();
  const view = renderProtected();
  const status = screen.getByRole("status");

  expect(status).toBeEmptyDOMElement();
  expect(status.querySelector("svg")).not.toBeInTheDocument();
  expect(screen.queryByRole("heading")).not.toBeInTheDocument();
  act(() => {
    vi.advanceTimersByTime(249);
  });
  expect(status.querySelector("svg")).not.toBeInTheDocument();
  act(() => {
    vi.advanceTimersByTime(1);
  });
  expect(status).toHaveTextContent("Загрузка профиля…");
  expect(screen.getByText("Загрузка профиля…")).toHaveClass("sr-only");
  expect(status.querySelector("svg")).toHaveClass(
    "animate-spin",
    "motion-reduce:animate-none",
  );
  expect(status.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  view.unmount();
  release();
});

it("не показывает индикатор, если проверка завершилась быстро", async () => {
  vi.useFakeTimers();
  const release = holdSession();
  const { client } = renderProtected();
  expect(screen.getByRole("status")).toBeEmptyDOMElement();

  release();
  await settleSessionWithFakeTimers(client);
  expect(
    screen.getByRole("complementary", { name: "Рабочее пространство" }),
  ).toBeVisible();
  await act(() => vi.advanceTimersByTime(250));
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

it("показывает защищённую страницу после одной проверки сессии", async () => {
  renderProtected();

  expect(
    await screen.findByRole("complementary", { name: "Рабочее пространство" }),
  ).toBeVisible();
  expect(requests).toEqual(["/api/auth/session"]);
  expect(replace).not.toHaveBeenCalled();
});

it("оставляет ввод имени открытым после Escape до сохранения", async () => {
  server.use(
    http.get("*/api/auth/session", () => HttpResponse.json(incompleteProfile)),
  );
  const user = userEvent.setup();

  const { client } = renderProtected();

  const name = await screen.findByRole("textbox", { name: "Имя" });
  expect(
    screen.queryByRole("complementary", { name: "Рабочее пространство" }),
  ).not.toBeInTheDocument();
  await waitFor(() => expect(name).toHaveFocus());
  await user.type(name, "Никита");
  await user.keyboard("{Escape}");
  expect(replace).not.toHaveBeenCalled();
  expect(name).toBeVisible();
  expect(name).toHaveValue("Никита");
  expect(name).toHaveFocus();

  await user.click(screen.getByRole("button", { name: "Продолжить" }));

  expect(
    await screen.findByRole("complementary", { name: "Рабочее пространство" }),
  ).toBeVisible();
  expect(client.getQueryData(authSessionQueryOptions().queryKey)).toEqual(
    profile,
  );
  expect(requests).toEqual(["/api/auth/session", "/api/auth/profile"]);
});

it("не показывает страницу из кэша до завершения проверки сессии", async () => {
  const release = holdSession();
  const client = new QueryClient();
  client.setQueryData(authSessionQueryOptions().queryKey, {
    username: "Старый профиль",
    needsProfile: false,
    email: "old_email@gmail.ru",
  });

  renderProtected(client);

  expect(
    screen.queryByRole("complementary", { name: "Рабочее пространство" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("status")).toBeInTheDocument();
  release();
  expect(
    await screen.findByRole("complementary", { name: "Рабочее пространство" }),
  ).toBeVisible();
});

it("забывает данные пространств, когда в сессии оказался другой пользователь", async () => {
  const client = new QueryClient();
  client.setQueryData(authSessionQueryOptions().queryKey, {
    username: "Старый профиль",
    needsProfile: false,
    email: "old_email@gmail.ru",
  });
  const boardsKey = ["workspace", "w-1", "boards"];
  const boardKey = ["boards", "b-1", "detail"];
  client.setQueryData(boardsKey, [{ title: "Чужая доска" }]);
  client.setQueryData(boardKey, { title: "Чужая доска", role: "owner" });

  renderProtected(client);

  expect(
    await screen.findByRole("complementary", { name: "Рабочее пространство" }),
  ).toBeVisible();
  expect(client.getQueryData(boardsKey)).toBeUndefined();
  expect(client.getQueryData(boardKey)).toBeUndefined();
});

it("сохраняет данные пространств, если пользователь тот же", async () => {
  const client = new QueryClient();
  client.setQueryData(authSessionQueryOptions().queryKey, profile);
  const boardsKey = ["workspace", "w-1", "boards"];
  client.setQueryData(boardsKey, [{ title: "Своя доска" }]);

  renderProtected(client);

  expect(
    await screen.findByRole("complementary", { name: "Рабочее пространство" }),
  ).toBeVisible();
  expect(client.getQueryData(boardsKey)).toEqual([{ title: "Своя доска" }]);
});

it("возвращает ко входу, если сессия закончилась при сохранении имени", async () => {
  let sessionExpired = false;
  server.use(
    http.get("*/api/auth/session", () =>
      sessionExpired
        ? new HttpResponse(null, { status: 401 })
        : HttpResponse.json(incompleteProfile),
    ),
    http.patch("*/api/auth/profile", () => {
      sessionExpired = true;
      return new HttpResponse(null, { status: 401 });
    }),
    http.post(
      "*/api/auth/refresh",
      () => new HttpResponse(null, { status: 401 }),
    ),
  );
  const user = userEvent.setup();

  renderProtected();

  await user.type(
    await screen.findByRole("textbox", { name: "Имя" }),
    "Никита",
  );
  await user.click(screen.getByRole("button", { name: "Продолжить" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/?auth=login"));
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("complementary", { name: "Рабочее пространство" }),
  ).not.toBeInTheDocument();
  expect(
    JSON.parse(window.localStorage.getItem("tabula:auth-return-path") ?? "{}"),
  ).toMatchObject({ pathname: "/w" });
});

it("переходит ко входу только после итогового 401 и сохраняет только pathname", async () => {
  window.history.replaceState(null, "", "/w?private=value#secret");
  server.use(
    http.get(
      "*/api/auth/session",
      () => new HttpResponse(null, { status: 401 }),
    ),
    http.post(
      "*/api/auth/refresh",
      () => new HttpResponse(null, { status: 401 }),
    ),
  );
  const client = new QueryClient();
  client.setQueryData(authSessionQueryOptions().queryKey, profile);
  renderProtected(client);
  const loading = screen.getByRole("status");

  await waitFor(() => expect(replace).toHaveBeenCalledWith("/?auth=login"));
  expect(screen.getByRole("status")).toBe(loading);
  expect(screen.queryByRole("link", { name: "Войти" })).not.toBeInTheDocument();
  expect(requests).toEqual([
    "/api/auth/session",
    "/api/auth/session",
    "/api/auth/refresh",
  ]);
  expect(
    screen.queryByRole("complementary", { name: "Рабочее пространство" }),
  ).not.toBeInTheDocument();
  expect(window.localStorage.getItem("tabula:auth-return-path")).not.toMatch(
    /private|secret/,
  );
  expect(
    JSON.parse(window.localStorage.getItem("tabula:auth-return-path") ?? "{}"),
  ).toMatchObject({ pathname: "/w" });
});

it.each(["до", "после"])(
  "сохраняет запасную ссылку и адрес возврата при refetch %s пяти секунд",
  async (when) => {
    vi.useFakeTimers();
    let redirectAt = 0;
    replace.mockImplementationOnce(() => {
      redirectAt = Date.now();
    });
    window.history.replaceState(null, "", "/w?filter=recent#section");
    server.use(
      http.get("*/api/auth/session", unauthorizedResponse),
      http.post("*/api/auth/refresh", unauthorizedResponse),
    );
    const { client } = renderProtected();
    await settleSessionWithFakeTimers(client);
    expect(replace.mock.calls).toEqual([["/?auth=login"]]);
    const storageKey = "tabula:auth-return-path";
    const saved = window.localStorage.getItem(storageKey);
    expect(JSON.parse(saved ?? "{}")).toMatchObject({ pathname: "/w" });

    const liveRegion = screen
      .getByRole("main")
      .querySelector('[aria-live="polite"]');
    expect(liveRegion).toBeEmptyDOMElement();
    await act(() => vi.advanceTimersByTime(redirectAt + 4999 - Date.now()));
    expect(
      screen.queryByRole("link", { name: "Войти" }),
    ).not.toBeInTheDocument();
    const release = holdSession(unauthorizedResponse);
    try {
      if (when === "до") await act(async () => returnToVisibleTab());
      await act(() => vi.advanceTimersByTime(1));
      const link = screen.getByRole("link", { name: "Войти" });
      if (when === "после") await act(async () => returnToVisibleTab());
      await act(() => vi.advanceTimersByTime(1));
      expect(client.isFetching()).toBe(1);
      expect(screen.getByRole("link", { name: "Войти" })).toBe(link);
      expect(link).toHaveAttribute("href", "/?auth=login");
      expect(liveRegion).toHaveTextContent("Переход задерживается.");
      expect(liveRegion).toContainElement(link);
    } finally {
      release();
      await settleSessionWithFakeTimers(client);
    }

    const link = screen.getByRole("link", { name: "Войти" });
    expect(link).toBeVisible();
    expect(
      screen.queryByRole("complementary", { name: "Рабочее пространство" }),
    ).not.toBeInTheDocument();
    expect(replace).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
    const user = userEvent.setup();
    await user.tab();
    expect(link).toHaveFocus();
    const activate = vi.fn<(event: Event) => void>((event) =>
      event.preventDefault(),
    );
    link.addEventListener("click", activate, { once: true });
    await user.keyboard("{Enter}");
    expect(activate).toHaveBeenCalledOnce();
    expect(window.localStorage.getItem(storageKey)).toBe(saved);
  },
);

it("завершает попытку перехода, если сервер подтвердил сессию", async () => {
  vi.useFakeTimers();
  server.use(
    http.get("*/api/auth/session", unauthorizedResponse),
    http.post("*/api/auth/refresh", unauthorizedResponse),
  );
  const { client } = renderProtected();
  await settleSessionWithFakeTimers(client);
  await act(() => vi.advanceTimersByTime(5000));
  expect(screen.getByRole("link", { name: "Войти" })).toBeVisible();

  server.use(http.get("*/api/auth/session", () => HttpResponse.json(profile)));
  await act(async () => returnToVisibleTab());
  await settleSessionWithFakeTimers(client);
  expect(
    screen.getByRole("complementary", { name: "Рабочее пространство" }),
  ).toBeVisible();
  expect(screen.queryByRole("link", { name: "Войти" })).not.toBeInTheDocument();
  expect(replace).toHaveBeenCalledTimes(1);

  server.use(http.get("*/api/auth/session", unauthorizedResponse));
  await act(async () => returnToVisibleTab());
  await settleSessionWithFakeTimers(client);
  expect(replace).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("link", { name: "Войти" })).not.toBeInTheDocument();
  expect(
    screen.queryByRole("complementary", { name: "Рабочее пространство" }),
  ).not.toBeInTheDocument();
});

it("начинает ожидание заново на новом pathname и очищает таймер при уходе", async () => {
  vi.useFakeTimers();
  let firstRedirectAt = 0;
  replace.mockImplementationOnce(() => {
    firstRedirectAt = Date.now();
  });
  server.use(
    http.get("*/api/auth/session", unauthorizedResponse),
    http.post("*/api/auth/refresh", unauthorizedResponse),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { gcTime: Infinity } },
  });
  const content = () => (
    <QueryClientProvider client={client}>
      <ProtectedLayout>
        <p>Защищённая страница</p>
      </ProtectedLayout>
    </QueryClientProvider>
  );
  const view = render(content());
  await settleSessionWithFakeTimers(client);
  await act(() => vi.advanceTimersByTime(100));
  expect(replace).toHaveBeenCalledTimes(1);

  const release = holdSession(unauthorizedResponse);
  try {
    window.history.replaceState(null, "", "/another-protected-path");
    view.rerender(content());
    await act(() => vi.advanceTimersByTime(249));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    await act(() => vi.advanceTimersByTime(1));
    expect(screen.getByRole("status")).toHaveTextContent("Загрузка профиля…");
  } finally {
    release();
    await settleSessionWithFakeTimers(client);
  }
  expect(replace).toHaveBeenCalledTimes(2);
  await act(() => vi.advanceTimersByTime(firstRedirectAt + 5000 - Date.now()));
  expect(screen.queryByRole("link", { name: "Войти" })).not.toBeInTheDocument();

  // После размонтирования утечку таймера уже не видно в DOM.
  const timersBeforeUnmount = vi.getTimerCount();
  view.unmount();
  expect(vi.getTimerCount()).toBe(timersBeforeUnmount - 1);
});

it("продолжает после существующего refresh, если сессия обновлена", async () => {
  let refreshed = false;
  server.use(
    http.get("*/api/auth/session", () =>
      refreshed
        ? HttpResponse.json(profile)
        : new HttpResponse(null, { status: 401 }),
    ),
    http.post("*/api/auth/refresh", () => {
      refreshed = true;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  renderProtected();

  expect(
    await screen.findByRole("complementary", { name: "Рабочее пространство" }),
  ).toBeVisible();
  expect(requests).toEqual([
    "/api/auth/session",
    "/api/auth/session",
    "/api/auth/refresh",
    "/api/auth/session",
  ]);
  expect(replace).not.toHaveBeenCalled();
});

it("отправляет на вход при 401 повторного запроса после успешного refresh", async () => {
  server.use(
    http.get(
      "*/api/auth/session",
      () => new HttpResponse(null, { status: 401 }),
    ),
    http.post(
      "*/api/auth/refresh",
      () => new HttpResponse(null, { status: 204 }),
    ),
  );
  renderProtected();

  await waitFor(() => expect(replace).toHaveBeenCalledWith("/?auth=login"));
  expect(requests).toEqual([
    "/api/auth/session",
    "/api/auth/session",
    "/api/auth/refresh",
    "/api/auth/session",
  ]);
  expect(screen.queryByRole("heading")).not.toBeInTheDocument();
});

it.each(["network", "server", "refresh-network", "refresh-server"])(
  "при ошибке %s скрывает кэш и позволяет повторить проверку без выхода",
  async (kind) => {
    server.use(
      http.get("*/api/auth/session", () => {
        if (kind.startsWith("refresh"))
          return new HttpResponse(null, { status: 401 });
        return kind === "network"
          ? HttpResponse.error()
          : new HttpResponse(null, { status: 500 });
      }),
      http.post("*/api/auth/refresh", () =>
        kind === "refresh-network"
          ? HttpResponse.error()
          : new HttpResponse(null, { status: 503 }),
      ),
    );
    const client = new QueryClient();
    client.setQueryData(authSessionQueryOptions().queryKey, profile);
    renderProtected(client);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Не удалось загрузить профиль.",
    );
    expect(
      screen.queryByRole("complementary", { name: "Рабочее пространство" }),
    ).not.toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
    expect(window.localStorage.length).toBe(0);

    const release = holdSession();
    await userEvent.click(
      screen.getByRole("button", { name: "Попробовать снова" }),
    );
    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(
      screen.queryByRole("complementary", { name: "Рабочее пространство" }),
    ).not.toBeInTheDocument();
    release();
    expect(
      await screen.findByRole("complementary", {
        name: "Рабочее пространство",
      }),
    ).toBeVisible();
    expect(replace).not.toHaveBeenCalled();
  },
);

it.each([500, 401])(
  "скрывает уже открытую страницу после ошибки %i повторной проверки",
  async (status) => {
    const { client } = renderProtected();
    expect(
      await screen.findByRole("complementary", {
        name: "Рабочее пространство",
      }),
    ).toBeVisible();
    server.use(
      http.get("*/api/auth/session", () => new HttpResponse(null, { status })),
      http.post(
        "*/api/auth/refresh",
        () => new HttpResponse(null, { status: 401 }),
      ),
    );

    await act(() =>
      client.refetchQueries({ queryKey: authSessionQueryOptions().queryKey }),
    );

    expect(
      await screen.findByRole(status === 401 ? "status" : "alert"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("complementary", { name: "Рабочее пространство" }),
    ).not.toBeInTheDocument();
    expect(replace.mock.calls).toEqual(
      status === 401 ? [["/?auth=login"]] : [],
    );
  },
);

it("ошибка сохранения имени не закрывает форму и допускает повтор", async () => {
  server.use(
    http.get("*/api/auth/session", () => HttpResponse.json(incompleteProfile)),
    http.patch(
      "*/api/auth/profile",
      () => new HttpResponse(null, { status: 500 }),
    ),
  );
  renderProtected();
  const user = userEvent.setup();
  await user.type(
    await screen.findByRole("textbox", { name: "Имя" }),
    "Никита",
  );
  await user.click(screen.getByRole("button", { name: "Продолжить" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Не удалось сохранить имя.",
  );
  expect(screen.getByRole("textbox", { name: "Имя" })).toHaveValue("Никита");
  expect(replace).not.toHaveBeenCalled();
  server.use(
    http.patch("*/api/auth/profile", () => HttpResponse.json(profile)),
  );
  await user.click(screen.getByRole("button", { name: "Продолжить" }));
  expect(
    await screen.findByRole("complementary", { name: "Рабочее пространство" }),
  ).toBeVisible();
});

it("возвращает после входа в новой вкладке с отдельным QueryClient", async () => {
  server.use(
    http.get(
      "*/api/auth/session",
      () => new HttpResponse(null, { status: 401 }),
    ),
    http.post(
      "*/api/auth/refresh",
      () => new HttpResponse(null, { status: 401 }),
    ),
  );
  const view = renderProtected();
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/?auth=login"));
  const saved = window.localStorage.getItem("tabula:auth-return-path");
  expect(saved).not.toBeNull();
  view.unmount();
  replace.mockClear();
  const otherTabClient = new QueryClient();
  window.history.replaceState(
    null,
    "",
    `/auth/confirm#token=${"A".repeat(43)}`,
  );
  const confirmation = render(
    <QueryClientProvider client={otherTabClient}>
      <AuthConfirmPage />
    </QueryClientProvider>,
  );

  await waitFor(() => expect(replace).toHaveBeenCalledWith("/w"));
  expect(window.localStorage.getItem("tabula:auth-return-path")).toBeNull();
  expect(
    otherTabClient.getQueryData(authSessionQueryOptions().queryKey),
  ).toEqual(profile);
  confirmation.unmount();
  window.history.replaceState(null, "", "/w");
  server.use(http.get("*/api/auth/session", () => HttpResponse.json(profile)));
  renderProtected(otherTabClient);
  expect(
    await screen.findByRole("complementary", { name: "Рабочее пространство" }),
  ).toBeVisible();
});

it("переходит ко входу даже при недоступном localStorage", async () => {
  vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
    throw new DOMException("Недоступно", "SecurityError");
  });
  server.use(
    http.get(
      "*/api/auth/session",
      () => new HttpResponse(null, { status: 401 }),
    ),
    http.post(
      "*/api/auth/refresh",
      () => new HttpResponse(null, { status: 401 }),
    ),
  );
  renderProtected();
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/?auth=login"));
});
