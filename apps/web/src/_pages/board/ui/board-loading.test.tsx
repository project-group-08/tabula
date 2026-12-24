import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { BoardLoading } from "./board-loading";

let reducedMotion = false;

beforeEach(() => {
  reducedMotion = false;
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reducedMotion && query.includes("reduce"),
  }));
});

function fill(container: HTMLElement) {
  const element = container.querySelector<HTMLElement>(
    '[data-slot="progress-fill"]',
  );
  if (!element) throw new Error("Нет полосы загрузки");
  return element;
}

it("показывает только название и долю загруженного", () => {
  const { container } = render(<BoardLoading percent={50} />);

  expect(
    screen.getByRole("progressbar", { name: "Загрузка доски" }),
  ).toHaveAttribute("value", "50");
  expect(container.textContent).toBe("Tabula");
});

it("плавно доводит полосу до загруженной доли", async () => {
  const { container } = render(<BoardLoading percent={50} />);

  expect(fill(container).style.width).toBe("0%");
  await waitFor(() =>
    expect(parseFloat(fill(container).style.width)).toBeGreaterThan(45),
  );
  expect(parseFloat(fill(container).style.width)).toBeLessThanOrEqual(70);
});

it("без анимации сразу показывает загруженную долю", async () => {
  reducedMotion = true;
  const { container } = render(<BoardLoading percent={75} />);

  await waitFor(() => expect(fill(container).style.width).toBe("75%"));
});

it("доводит полосу до конца и плавно скрывается", async () => {
  const { container, rerender } = render(<BoardLoading percent={75} />);

  rerender(<BoardLoading percent={100} />);

  expect(container.firstElementChild).toHaveAttribute("data-finished");
  await waitFor(() => expect(container).toBeEmptyDOMElement());
});

it("не показывается, если всё уже загружено", () => {
  const { container } = render(<BoardLoading percent={100} />);

  expect(container).toBeEmptyDOMElement();
});
