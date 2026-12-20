import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Hand, MousePointer2 } from "lucide-react";
import { describe, expect, it, vi } from "vitest";

import { Toolbar } from ".";

describe("Toolbar", () => {
  it("renders supplied groups and delegates selection to the consumer", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn<(value: string) => void>();
    const groups = {
      select: {
        label: "Выделение",
        options: {
          select: { value: "select", label: "Выделение", icon: MousePointer2 },
        },
      },
      hand: {
        label: "Рука",
        separatorBefore: true,
        options: { hand: { value: "hand", label: "Рука", icon: Hand } },
      },
    };
    const { rerender } = render(
      <Toolbar tools={groups} value="select" onValueChange={onValueChange} />,
    );
    expect(
      screen.getByRole("group", { name: "Инструменты" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Выделение" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(screen.getByRole("button", { name: "Рука" }));
    expect(onValueChange).toHaveBeenCalledWith("hand");
    rerender(
      <Toolbar tools={groups} value="hand" onValueChange={onValueChange} />,
    );
    expect(screen.getByRole("button", { name: "Рука" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("показывает пояснение после инструментов", () => {
    render(
      <Toolbar
        tools={{
          pointer: {
            label: "Перемещение",
            options: {
              select: { value: "select", label: "Выделение", icon: Hand },
            },
          },
        }}
        value="select"
        onValueChange={vi.fn<(value: string) => void>()}
        trailing={<span>Просмотр</span>}
      />,
    );

    expect(
      screen.getByRole("group", { name: "Инструменты" }),
    ).toHaveTextContent("Просмотр");
  });
});
