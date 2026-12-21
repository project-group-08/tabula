import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { TopBar } from "./top-bar";

type Props = Parameters<typeof TopBar>[0];

function props(overrides: Partial<Props> = {}): Props {
  return {
    title: "Доска",
    backHref: "/w/7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f",
    onHistoryToggle: () => undefined,
    onResolvedCommentsToggle: () => undefined,
    ...overrides,
  };
}

function setup(overrides: Partial<Props> = {}) {
  const view = render(<TopBar {...props(overrides)} />);
  return { user: userEvent.setup(), ...view };
}

describe("TopBar", () => {
  it("показывает название доски и ссылку назад", () => {
    setup({ title: "Мозговой штурм" });

    const bar = within(screen.getByRole("navigation", { name: "Доска" }));
    expect(
      bar.getByRole("heading", { name: "Мозговой штурм" }),
    ).toBeInTheDocument();
    expect(bar.getByRole("link", { name: "Ко всем доскам" })).toHaveAttribute(
      "href",
      "/w/7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f",
    );
  });

  it("без onRename не даёт переименовать доску", () => {
    setup();

    expect(
      screen.queryByRole("button", { name: "Доска" }),
    ).not.toBeInTheDocument();
  });

  it("переименовывает доску по Enter", async () => {
    const onRename = vi.fn<(title: string) => void>();
    const { user } = setup({ onRename });

    await user.click(screen.getByRole("button", { name: "Доска" }));
    const input = screen.getByRole("textbox", { name: "Название доски" });
    expect(input).toHaveFocus();
    await user.keyboard("  Ретро  {Enter}");

    expect(onRename).toHaveBeenCalledExactlyOnceWith("Ретро");
    expect(
      screen.queryByRole("textbox", { name: "Название доски" }),
    ).not.toBeInTheDocument();
  });

  it("сохраняет название, когда поле теряет фокус", async () => {
    const onRename = vi.fn<(title: string) => void>();
    const { user } = setup({ onRename });

    await user.click(screen.getByRole("button", { name: "Доска" }));
    await user.keyboard("Планирование");
    await user.click(document.body);

    expect(onRename).toHaveBeenCalledExactlyOnceWith("Планирование");
  });

  it("не сохраняет по Escape, пустое и прежнее название", async () => {
    const onRename = vi.fn<(title: string) => void>();
    const { user } = setup({ onRename });
    const rename = async (keys: string) => {
      await user.click(screen.getByRole("button", { name: "Доска" }));
      await user.keyboard(keys);
    };

    await rename("Другое{Escape}");
    await rename("   {Enter}");
    await rename("Доска{Enter}");

    expect(onRename).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Доска" })).toBeInTheDocument();
  });

  it("открывает историю версий из меню доски", async () => {
    const onHistoryToggle = vi.fn<() => void>();
    const { user } = setup({ onHistoryToggle });

    const bar = within(screen.getByRole("navigation", { name: "Доска" }));
    await user.click(bar.getByRole("button", { name: "Меню доски" }));
    await user.click(await screen.findByRole("menuitem", { name: "История" }));
    expect(onHistoryToggle).toHaveBeenCalledOnce();
  });

  it("открывает экспорт в изображение кнопкой-иконкой", async () => {
    const onExport = vi.fn<() => void>();
    const { user } = setup({
      onExport,
      share: <button type="button">Поделиться</button>,
    });

    await user.click(
      screen.getByRole("button", { name: "Экспорт в изображение" }),
    );

    expect(onExport).toHaveBeenCalledOnce();
  });

  it("выводит переданные присутствие и статус связи", () => {
    setup({
      presence: <button type="button">На доске сейчас 3</button>,
      status: <span>Нет соединения</span>,
    });

    expect(
      screen.getByRole("button", { name: "На доске сейчас 3" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Нет соединения")).toBeInTheDocument();
  });

  it("без экспорта и «Поделиться» не показывает их кнопки", () => {
    setup();

    expect(
      screen.queryByRole("button", { name: "Экспорт в изображение" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Поделиться" }),
    ).not.toBeInTheDocument();
  });

  it("открывает список решённых комментариев из меню доски", async () => {
    const onResolvedCommentsToggle = vi.fn<() => void>();
    const { user } = setup({ onResolvedCommentsToggle });

    await user.click(screen.getByRole("button", { name: "Меню доски" }));
    await user.click(
      await screen.findByRole("menuitem", { name: "Решённые комментарии" }),
    );

    expect(onResolvedCommentsToggle).toHaveBeenCalledOnce();
  });

  it("выводит переданную кнопку «Поделиться»", () => {
    setup({ share: <button type="button">Поделиться</button> });

    expect(
      screen.getByRole("button", { name: "Поделиться" }),
    ).toBeInTheDocument();
  });
});
