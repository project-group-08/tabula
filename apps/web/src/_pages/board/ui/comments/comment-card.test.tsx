import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { CommentCard } from "./comment-card";

afterEach(() => vi.restoreAllMocks());

it("не даёт карточке уйти за нижний край слоя", () => {
  const layer = document.createElement("div");
  vi.spyOn(layer, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "offsetParent", "get").mockReturnValue(layer);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(300);

  render(
    <CommentCard pin={{ x: 10, y: 780 }} label="Обсуждение">
      <p>Текст</p>
    </CommentCard>,
  );

  expect(screen.getByRole("region", { name: "Обсуждение" })).toHaveStyle({
    top: "484px",
  });
});
