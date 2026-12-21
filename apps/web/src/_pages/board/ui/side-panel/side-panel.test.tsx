import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/shared/ui/tooltip";

import { SidePanel } from "./side-panel";

function renderPanel(props: { closeOnEscape?: boolean } = {}) {
  const onClose = vi.fn<() => void>();
  render(
    <TooltipProvider>
      <SidePanel title="История" onClose={onClose} {...props}>
        <input aria-label="Поиск" />
      </SidePanel>
    </TooltipProvider>,
  );
  return { onClose };
}

describe("SidePanel", () => {
  it("называется своим заголовком и закрывается кнопкой", async () => {
    const user = userEvent.setup();
    const { onClose } = renderPanel();

    expect(
      screen.getByRole("complementary", { name: "История" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Закрыть панель" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("закрывается по Escape, но не из поля ввода", async () => {
    const user = userEvent.setup();
    const { onClose } = renderPanel();

    await user.click(screen.getByRole("textbox", { name: "Поиск" }));
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();

    (document.activeElement as HTMLElement).blur();
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("не закрывается по Escape, пока поверх открыто другое", async () => {
    const user = userEvent.setup();
    const { onClose } = renderPanel({ closeOnEscape: false });

    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
  });
});
