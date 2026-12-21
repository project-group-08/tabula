import { render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { BoardClient } from "./board-client";
import type { BoardProgress } from "./board-loading";

const report = vi.hoisted(() => ({
  progress: { percent: 0, failed: false } as BoardProgress,
}));

vi.mock("./board", () => ({
  Board: ({
    onProgress,
  }: {
    onProgress: (progress: BoardProgress) => void;
  }) => {
    useEffect(() => {
      onProgress(report.progress);
    }, [onProgress]);
    return <div data-testid="board" />;
  },
}));

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});

it("закрывает доску экраном загрузки, пока она грузится", async () => {
  report.progress = { percent: 50, failed: false };
  render(<BoardClient boardId="b1" />);

  expect(
    screen.getByRole("progressbar", { name: "Загрузка доски" }),
  ).toHaveAttribute("value", "0");
  expect(await screen.findByTestId("board")).toBeInTheDocument();
  await waitFor(() =>
    expect(
      screen.getByRole("progressbar", { name: "Загрузка доски" }),
    ).toHaveAttribute("value", "50"),
  );
});

it("убирает экран загрузки, когда доска готова", async () => {
  report.progress = { percent: 100, failed: false };
  render(<BoardClient boardId="b1" />);

  expect(await screen.findByTestId("board")).toBeInTheDocument();
  await waitFor(() =>
    expect(
      screen.queryByRole("progressbar", { name: "Загрузка доски" }),
    ).not.toBeInTheDocument(),
  );
});

it("убирает экран загрузки, если доска не открылась", async () => {
  report.progress = { percent: 25, failed: true };
  render(<BoardClient boardId="b1" />);

  expect(await screen.findByTestId("board")).toBeInTheDocument();
  expect(
    screen.queryByRole("progressbar", { name: "Загрузка доски" }),
  ).not.toBeInTheDocument();
});
