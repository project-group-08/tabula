import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Hand, MousePointer2 } from "lucide-react";
import { describe, expect, it, vi } from "vitest";

import { ToolPicker } from ".";

const options = {
  select: { value: "select", label: "Выделение", icon: MousePointer2 },
  hand: { value: "hand", label: "Рука", icon: Hand },
};

describe("ToolPicker", () => {
  it("рисует одиночный инструмент без меню", async () => {
    const onValueChange = vi.fn<(value: string) => void>();
    render(
      <ToolPicker
        label="Указатель"
        options={{ select: options.select }}
        value="select"
        onValueChange={onValueChange}
      />,
    );
    expect(screen.getAllByRole("button")).toHaveLength(1);
    const button = screen.getByRole("button", { name: "Выделение" });
    expect(button).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(button);
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith("select");
  });

  it("показывает активный вариант и передаёт выбор из меню", async () => {
    const onValueChange = vi.fn<(value: string) => void>();
    render(
      <ToolPicker
        label="Перемещение"
        options={options}
        value="hand"
        onValueChange={onValueChange}
      />,
    );
    expect(screen.getByRole("button", { name: "Рука" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(screen.getByRole("button", { name: "Перемещение" }));
    expect(
      await screen.findByRole("menuitemradio", { name: "Рука" }),
    ).toHaveAttribute("aria-checked", "true");
    await userEvent.click(
      screen.getByRole("menuitemradio", { name: "Выделение" }),
    );
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith("select");
  });

  it("блокирует обе кнопки", () => {
    render(
      <ToolPicker
        label="Перемещение"
        options={options}
        value="select"
        disabled
        onValueChange={() => {}}
      />,
    );
    for (const button of screen.getAllByRole("button"))
      expect(button).toBeDisabled();
  });
  it("обновляет варианты и выделение после изменения props", () => {
    const onValueChange = vi.fn<(value: string) => void>();
    const { rerender } = render(
      <ToolPicker
        label="Перемещение"
        options={options}
        value="hand"
        onValueChange={onValueChange}
      />,
    );
    expect(screen.getByRole("button", { name: "Рука" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    rerender(
      <ToolPicker
        label="Перемещение"
        options={{ select: options.select }}
        value="hand"
        onValueChange={onValueChange}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "Рука" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Выделение" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });
});
