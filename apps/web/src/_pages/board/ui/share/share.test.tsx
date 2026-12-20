import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { BoardUiProvider } from "../../model/board-ui";
import { Share } from "./share";

function setup() {
  const user = userEvent.setup();
  render(
    <BoardUiProvider>
      <Share />
    </BoardUiProvider>,
  );
  return user;
}

const popover = () =>
  within(screen.getByRole("dialog", { name: "Поделиться доской" }));

describe("Share", () => {
  it("копирует ссылку на доску", async () => {
    const user = setup();
    await user.click(screen.getByRole("button", { name: "Поделиться" }));

    await user.click(
      popover().getByRole("button", { name: "Скопировать ссылку" }),
    );

    await expect(navigator.clipboard.readText()).resolves.toBe(
      window.location.href,
    );
    expect(
      popover().getByRole("button", { name: "Ссылка скопирована" }),
    ).toBeInTheDocument();
  });

  it("не предлагает экспорт: он в шапке доски, кнопкой-иконкой", async () => {
    const user = setup();
    await user.click(screen.getByRole("button", { name: "Поделиться" }));

    expect(
      popover().queryByRole("button", { name: /Экспорт/ }),
    ).not.toBeInTheDocument();
  });
});
