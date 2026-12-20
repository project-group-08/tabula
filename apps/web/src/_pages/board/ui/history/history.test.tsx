import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/shared/ui/toast";

import { BoardUiProvider, useBoardUi } from "../../model/board-ui";
import type { BoardVersion } from "../../model/versions";
import { HistoryPanel } from "./history-panel";
import { VersionBanner } from "./version-banner";

const state = vi.hoisted(() => ({
  versions: [] as BoardVersion[],
  readOnly: false,
}));

vi.mock("../../model/versions", () => ({
  useBoardVersions: () => state.versions,
}));
vi.mock("../../model/read-only", () => ({
  useReadOnly: () => state.readOnly,
}));

function ToggleHistory() {
  const toggle = useBoardUi((ui) => ui.toggleHistory);
  return (
    <button type="button" onClick={toggle}>
      История
    </button>
  );
}

function setup() {
  render(
    <ToastProvider>
      <BoardUiProvider>
        <ToggleHistory />
        <HistoryPanel />
        <VersionBanner />
      </BoardUiProvider>
    </ToastProvider>,
  );
  return userEvent.setup();
}

type User = ReturnType<typeof userEvent.setup>;

async function openHistory(user: User) {
  await user.click(screen.getByRole("button", { name: "История" }));
}

const panel = () =>
  within(screen.getByRole("complementary", { name: "История" }));

describe("История версий", () => {
  beforeEach(() => {
    state.versions = [
      { id: "v2", createdAt: new Date(2020, 10, 8, 14, 20), author: "Никита" },
      { id: "v1", createdAt: new Date(2020, 10, 7, 11, 5), author: "Андрей" },
    ];
    state.readOnly = false;
  });

  it("открывается кнопкой на текущей версии", async () => {
    const user = setup();
    expect(
      screen.queryByRole("complementary", { name: "История" }),
    ).not.toBeInTheDocument();

    await openHistory(user);

    expect(
      panel().getByRole("button", { name: /Текущая версия/ }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("говорит, что версий нет, если сохранённых версий нет", async () => {
    state.versions = [];
    const user = setup();

    await openHistory(user);

    expect(
      panel().getByText("Сохранённых версий пока нет"),
    ).toBeInTheDocument();
  });

  it("выбранная версия показывает плашку, а «К текущей версии» её убирает", async () => {
    const user = setup();
    await openHistory(user);

    await user.click(panel().getByRole("button", { name: /8\sноября\s2020/ }));

    const banner = within(screen.getByRole("status"));
    expect(
      banner.getByText("Версия от 8 ноября 2020, 14:20"),
    ).toBeInTheDocument();

    await user.click(banner.getByRole("button", { name: "К текущей версии" }));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(
      panel().getByRole("button", { name: /Текущая версия/ }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("после подтверждения восстанавливает версию, закрывает историю и сообщает об этом", async () => {
    const user = setup();
    await openHistory(user);
    await user.click(panel().getByRole("button", { name: /7\sноября\s2020/ }));

    await user.click(
      within(screen.getByRole("status")).getByRole("button", {
        name: "Восстановить",
      }),
    );

    const dialog = within(
      screen.getByRole("dialog", {
        name: /^Восстановить версию от\s7\sноября\s2020\?$/,
      }),
    );
    await user.click(dialog.getByRole("button", { name: "Восстановить" }));

    expect(
      screen.queryByRole("dialog", { name: /^Восстановить версию/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("complementary", { name: "История" }),
    ).not.toBeInTheDocument();
    expect(
      await screen.findByText(/^Восстановлена версия от\s7\sноября\s2020$/),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Прежнее состояние доски сохранено в истории"),
    ).toBeInTheDocument();
  });

  it("в режиме просмотра версию нельзя восстановить", async () => {
    state.readOnly = true;
    const user = setup();
    await openHistory(user);
    await user.click(panel().getByRole("button", { name: /7\sноября\s2020/ }));

    expect(
      within(screen.getByRole("status")).queryByRole("button", {
        name: "Восстановить",
      }),
    ).not.toBeInTheDocument();
  });
  it("закрывается кликом мимо панели и по Escape", async () => {
    const user = setup();
    const isOpen = () =>
      screen.queryByRole("complementary", { name: "История" }) !== null;

    await openHistory(user);
    await user.click(panel().getByRole("button", { name: /8\sноября\s2020/ }));
    await user.click(within(screen.getByRole("status")).getByText(/Версия от/));
    expect(isOpen()).toBe(true);

    await user.click(document.body);
    expect(isOpen()).toBe(false);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    await openHistory(user);
    await user.keyboard("{Escape}");
    expect(isOpen()).toBe(false);
  });
  it("у сохранённых версий нет имён авторов", async () => {
    const user = setup();

    await openHistory(user);

    expect(
      panel().getByRole("button", { name: /8\sноября\s2020/ }),
    ).not.toHaveTextContent("Никита");
  });
});
