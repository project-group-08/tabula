import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PageHeader } from ".";

describe("PageHeader", () => {
  it("показывает заголовок первого уровня без описания и действий", () => {
    const { container } = render(<PageHeader title="Доски" />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Доски" }),
    ).toBeInTheDocument();
    expect(container.querySelector("header")?.children).toHaveLength(1);
  });

  it("показывает описание и действия", () => {
    render(
      <PageHeader
        title="Корзина"
        description="Удалённые доски можно восстановить"
        actions={<button type="button">Очистить</button>}
      />,
    );

    expect(
      screen.getByText("Удалённые доски можно восстановить"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Очистить" }),
    ).toBeInTheDocument();
  });

  it("принимает разметку в описании", () => {
    render(
      <PageHeader
        title="Участники"
        description={<span data-testid="placeholder" />}
      />,
    );

    expect(screen.getByTestId("placeholder")).toBeInTheDocument();
  });
});
