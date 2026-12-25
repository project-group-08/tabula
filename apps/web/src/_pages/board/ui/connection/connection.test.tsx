import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/shared/ui/toast";

import { ConnectionLabel, ConnectionToasts } from "./connection";

function setOnline(online: boolean) {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
  act(() => {
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  });
}

function setup() {
  render(
    <ToastProvider>
      <ConnectionLabel />
      <ConnectionToasts />
    </ToastProvider>,
  );
}

describe("Связь с доской", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("при работающей сети ничего не показывает", () => {
    setup();

    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(screen.queryByText("Связь восстановлена")).not.toBeInTheDocument();
  });

  it("без сети пишет «Нет соединения»", () => {
    setup();

    setOnline(false);

    expect(screen.getByRole("status")).toHaveTextContent("Нет соединения");
  });

  it("когда сеть вернулась, убирает метку и сообщает, что доска обновлена", async () => {
    setup();
    setOnline(false);

    setOnline(true);

    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(await screen.findByText("Связь восстановлена")).toBeInTheDocument();
    expect(screen.getByText("Доска обновлена")).toBeInTheDocument();
  });

  it("показывает обрыв сокета при работающей сети и сообщает о возврате", async () => {
    const { rerender } = render(
      <ToastProvider>
        <ConnectionLabel status="disconnected" />
        <ConnectionToasts status="disconnected" />
      </ToastProvider>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Нет соединения");

    rerender(
      <ToastProvider>
        <ConnectionLabel status="connecting" />
        <ConnectionToasts status="connecting" />
      </ToastProvider>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Нет соединения");
    expect(screen.queryByText("Связь восстановлена")).not.toBeInTheDocument();

    rerender(
      <ToastProvider>
        <ConnectionLabel status="connected" />
        <ConnectionToasts status="connected" />
      </ToastProvider>,
    );

    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(await screen.findByText("Связь восстановлена")).toBeInTheDocument();
  });

  it("не показывает обрыв, пока доска подключается в первый раз", () => {
    render(
      <ToastProvider>
        <ConnectionLabel status="connecting" />
      </ToastProvider>,
    );

    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });
});
