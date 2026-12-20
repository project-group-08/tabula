import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { UndoRedo } from ".";

describe("UndoRedo", () => {
  it("calls enabled actions and updates availability from props", async () => {
    const user = userEvent.setup();
    const onUndo = vi.fn<() => void>();
    const onRedo = vi.fn<() => void>();
    const { rerender } = render(
      <UndoRedo canUndo canRedo={false} onUndo={onUndo} onRedo={onRedo} />,
    );
    expect(
      screen.getByRole("group", { name: "История изменений" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Отменить" }));
    await user.click(screen.getByRole("button", { name: "Повторить" }));
    expect(onUndo).toHaveBeenCalledOnce();
    expect(onRedo).not.toHaveBeenCalled();
    rerender(
      <UndoRedo canUndo={false} canRedo onUndo={onUndo} onRedo={onRedo} />,
    );
    expect(screen.getByRole("button", { name: "Отменить" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Повторить" }));
    expect(onRedo).toHaveBeenCalledOnce();
  });
});
