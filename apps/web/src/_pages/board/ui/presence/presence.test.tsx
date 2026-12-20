import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { PresenceProvider } from "../../model/presence";
import { Presence } from "./presence";

const camera = vi.hoisted(() => ({
  x: 100,
  y: 50,
  center: () => ({ x: 600, y: 450 }),
  set: vi.fn<(state: { x?: number; y?: number }) => void>(),
}));

vi.mock("apeiro/react", () => ({
  useBoard: () => ({ camera }),
}));

function setup() {
  render(
    <PresenceProvider>
      <Presence />
    </PresenceProvider>,
  );
  return userEvent.setup();
}

describe("Presence", () => {
  it("показывает, сколько человек на доске, и их инициалы", () => {
    setup();

    const trigger = screen.getByRole("button", { name: "На доске сейчас 3" });
    expect(trigger).toHaveTextContent("НАЕ");
  });

  it("по клику открывает список с ролями и пометкой «Вы»", async () => {
    const user = setup();

    await user.click(screen.getByRole("button", { name: "На доске сейчас 3" }));

    const popup = within(await screen.findByRole("dialog"));
    const me = popup.getByRole("button", { name: /Никита/ });
    expect(me).toHaveTextContent("Вы");
    expect(me).toHaveTextContent("Владелец");
    expect(me).toBeDisabled();
    expect(popup.getByRole("button", { name: /Андрей/ })).toHaveTextContent(
      "Редактор",
    );
    expect(popup.queryByText(/перейти к курсору/)).not.toBeInTheDocument();
    expect(popup.getByText("На доске сейчас 3")).toHaveClass("sr-only");
  });

  it("по имени участника переносит камеру к его курсору и закрывает список", async () => {
    const user = setup();
    await user.click(screen.getByRole("button", { name: "На доске сейчас 3" }));

    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: /Екатерина/,
      }),
    );

    expect(camera.set).toHaveBeenCalledExactlyOnceWith({
      x: 100 + 420 - 600,
      y: 50 + 360 - 450,
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
