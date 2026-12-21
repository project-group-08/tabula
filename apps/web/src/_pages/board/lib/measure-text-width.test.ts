import { afterEach, expect, it, vi } from "vitest";

import { measureTextWidth } from "./measure-text-width";

type Rect = { top: number; right: number };

// Раскладки в jsdom нет: подставляем прямоугольники строк для каждого текстового узла.
function layout(box: HTMLElement, lines: Map<string, Rect[]>, bottom = 60) {
  vi.spyOn(box, "getBoundingClientRect").mockReturnValue(
    DOMRect.fromRect({ x: 100, y: 0, width: 240, height: bottom }),
  );
  for (const element of box.querySelectorAll("span")) {
    vi.spyOn(element, "getBoundingClientRect").mockReturnValue(
      DOMRect.fromRect({ x: 100, y: 0, width: 240, height: bottom }),
    );
  }
  // Настоящий Range: в jsdom у него нет getClientRects, добавляем его сами.
  const range = document.createRange();
  let current = "";
  vi.spyOn(range, "selectNodeContents").mockImplementation((node) => {
    current = node.textContent ?? "";
  });
  Object.assign(range, { getClientRects: () => lines.get(current) ?? [] });
  vi.spyOn(document, "createRange").mockReturnValue(range);
}

afterEach(() => {
  document.body.innerHTML = "";
});

function preview() {
  const box = document.createElement("span");
  box.innerHTML =
    "<span>Андрей</span><span>Стрелка должна идти от сервиса к базе</span>";
  document.body.append(box);
  return box;
}

it("берёт правый край самой длинной строки, а не ширину блока", () => {
  const box = preview();
  layout(
    box,
    new Map([
      ["Андрей", [{ top: 0, right: 160 }]],
      [
        "Стрелка должна идти от сервиса к базе",
        [
          { top: 20, right: 318.2 },
          { top: 40, right: 250 },
        ],
      ],
    ]),
  );

  expect(measureTextWidth(box, 240)).toBe(219);
});

it("не считает строки, срезанные line-clamp, и не выходит за предел", () => {
  const box = preview();
  layout(
    box,
    new Map([
      ["Андрей", [{ top: 0, right: 160 }]],
      [
        "Стрелка должна идти от сервиса к базе",
        [
          { top: 20, right: 300 },
          { top: 70, right: 339 },
        ],
      ],
    ]),
  );
  expect(measureTextWidth(box, 240)).toBe(200);

  layout(box, new Map([["Андрей", [{ top: 0, right: 500 }]]]));
  expect(measureTextWidth(box, 240)).toBe(240);
});
