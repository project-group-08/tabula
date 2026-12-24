import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Zoom } from ".";
import { TooltipProvider } from "../tooltip";

function createProps(zoomPercent = 100) {
  return {
    zoomPercent,
    canZoomIn: true,
    canZoomOut: true,
    onShowAll: vi.fn<() => void>(),
    onShowSelection: vi.fn<() => void>(),
    onZoomIn: vi.fn<() => void>(),
    onZoomOut: vi.fn<() => void>(),
    onSetZoom: vi.fn<(percent: number) => void>(),
  };
}

describe("Zoom", () => {
  it("shows the zoom percent and delegates the steps to the consumer", async () => {
    const user = userEvent.setup();
    const props = createProps(83);
    render(<Zoom {...props} />, { wrapper: TooltipProvider });
    expect(screen.getByRole("group", { name: "Масштаб" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Масштаб 83%" }),
    ).toHaveTextContent("83%");
    await user.click(screen.getByRole("button", { name: "Увеличить" }));
    await user.click(screen.getByRole("button", { name: "Уменьшить" }));
    expect(props.onZoomIn).toHaveBeenCalledOnce();
    expect(props.onZoomOut).toHaveBeenCalledOnce();
  });

  it("disables the steps the consumer cannot make", async () => {
    const user = userEvent.setup();
    const props = { ...createProps(), canZoomIn: false, canZoomOut: false };
    render(<Zoom {...props} />, { wrapper: TooltipProvider });
    const zoomIn = screen.getByRole("button", { name: "Увеличить" });
    const zoomOut = screen.getByRole("button", { name: "Уменьшить" });
    expect(zoomIn).toBeDisabled();
    expect(zoomOut).toBeDisabled();
    await user.click(zoomIn);
    await user.click(zoomOut);
    expect(props.onZoomIn).not.toHaveBeenCalled();
    expect(props.onZoomOut).not.toHaveBeenCalled();
  });

  it("opens the zoom menu from the percent and sends a preset", async () => {
    const user = userEvent.setup();
    const props = createProps(75);
    render(<Zoom {...props} />, { wrapper: TooltipProvider });
    await user.click(screen.getByRole("button", { name: "Масштаб 75%" }));
    await user.click(
      await screen.findByRole("menuitemradio", { name: "200%" }),
    );
    expect(props.onSetZoom).toHaveBeenCalledExactlyOnceWith(200);
  });
});
