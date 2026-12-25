import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { hexColor, type BoardEditor, type Box } from "apeiro";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";

import { TextPanel } from "./text-panel";

type Editing = { id: string; format: unknown; bounds: Box } | null;

const engine = vi.hoisted(() => ({
  elementType: "text",
  floatingOptions: undefined as unknown,
  anchor: undefined as unknown,
  editing: null as Editing,
  editingListeners: new Set<() => void>(),
  swatchRenders: 0,
  board: {} as {
    text: { apply: (command: unknown) => boolean };
    scene: { get: (id: string) => unknown };
  },
}));

vi.mock("apeiro/react", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useBoard: () => engine.board,
    useBoardState: (select: (editor: BoardEditor) => unknown) =>
      select(engine.board as unknown as BoardEditor),
    useTextEditing: () =>
      useSyncExternalStore(
        (onChange) => {
          engine.editingListeners.add(onChange);
          return () => engine.editingListeners.delete(onChange);
        },
        () => engine.editing,
      ),
    useFloating: (anchor: unknown, options: unknown) => {
      engine.anchor = anchor;
      engine.floatingOptions = options;
      return { ref: () => {}, style: {} };
    },
    useBoardTheme: () => "light",
  };
});

vi.mock("../color-swatch/color-swatch", async (importOriginal) => {
  const { createElement } = await import("react");
  const actual =
    await importOriginal<typeof import("../color-swatch/color-swatch")>();
  return {
    ColorSwatch: (props: ComponentProps<typeof actual.ColorSwatch>) => {
      engine.swatchRenders += 1;
      return createElement(actual.ColorSwatch, props);
    },
  };
});

function moveCamera(bounds: Box) {
  act(() => {
    if (engine.editing) engine.editing = { ...engine.editing, bounds };
    for (const listener of engine.editingListeners) listener();
  });
}

const baseFormat = {
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  font: null as string | null,
  fontSize: 14,
  autoSize: false,
  canAutoSize: false,
  color: hexColor("#18181b"),
  align: "left" as string,
  list: null,
  link: null,
};

function setup(
  format: Partial<typeof baseFormat> | null = {},
  elementType = "text",
) {
  engine.elementType = elementType;
  engine.editing =
    format === null
      ? null
      : {
          id: "a",
          format: { ...baseFormat, ...format },
          bounds: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
        };
  engine.swatchRenders = 0;
  engine.board = {
    text: { apply: vi.fn<(command: unknown) => boolean>(() => true) },
    scene: { get: (id) => ({ id, type: engine.elementType }) },
  };
  render(<TextPanel />);
  return { user: userEvent.setup(), apply: engine.board.text.apply };
}

describe("TextPanel", () => {
  it("не показывается, пока текст не редактируют", () => {
    setup(null);

    expect(
      screen.queryByRole("group", { name: "Форматирование текста" }),
    ).not.toBeInTheDocument();
  });

  it("держит текст открытым при нажатии на панель", () => {
    setup();

    expect(
      screen.getByRole("group", { name: "Форматирование текста" }),
    ).toHaveAttribute("data-ap-text-controls");
  });

  it.each([
    ["Жирный", "bold"],
    ["Курсив", "italic"],
    ["Подчёркнутый", "underline"],
    ["Зачёркнутый", "strike"],
  ] as const)("кнопка «%s» переключает %s", async (name, style) => {
    const { user, apply } = setup();

    await user.click(screen.getByRole("button", { name }));

    expect(apply).toHaveBeenCalledExactlyOnceWith({ type: "toggle", style });
  });

  it("отмечает включённые стили текста", () => {
    setup({ underline: true, strike: true });

    for (const [name, pressed] of [
      ["Жирный", "false"],
      ["Подчёркнутый", "true"],
      ["Зачёркнутый", "true"],
    ]) {
      expect(screen.getByRole("button", { name })).toHaveAttribute(
        "aria-pressed",
        pressed,
      );
    }
  });

  it("меняет размер шрифта", async () => {
    const { user, apply } = setup({ fontSize: 14 });

    await user.click(screen.getByRole("button", { name: "Размер шрифта" }));
    await user.click(await screen.findByRole("menuitemradio", { name: "24" }));

    expect(apply).toHaveBeenCalledExactlyOnceWith({
      type: "fontSize",
      size: 24,
    });
  });

  it("выравнивает кнопками и отмечает текущее", async () => {
    const { user, apply } = setup({ align: "left" });

    expect(
      screen.getByRole("button", { name: "По левому краю" }),
    ).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "По центру" }));

    expect(apply).toHaveBeenCalledExactlyOnceWith({
      type: "align",
      align: "center",
    });
  });

  it("меняет шрифт", async () => {
    const { user, apply } = setup({ font: "geist" });

    const trigger = screen.getByRole("button", { name: "Шрифт" });
    expect(trigger).toHaveTextContent("Geist");
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitemradio", { name: "Caveat" }),
    );

    expect(apply).toHaveBeenCalledExactlyOnceWith({
      type: "font",
      font: "hand",
    });
  });

  it("меняет цвет текста", async () => {
    const { user, apply } = setup();

    await user.click(screen.getByRole("button", { name: "Цвет текста" }));
    await user.click(await screen.findByRole("radio", { name: "Синий" }));

    expect(apply).toHaveBeenCalledExactlyOnceWith({
      type: "color",
      color: hexColor("#2563eb"),
    });
  });

  it("держится у элемента на расстоянии подсказки", () => {
    setup();

    expect(engine.floatingOptions).toEqual({ gap: 8 });
  });

  it("длинное название шрифта обрезает, а полное показывает в подсказке", async () => {
    const { user } = setup({ font: "mono" });

    const trigger = screen.getByRole("button", { name: "Шрифт" });
    expect(trigger).toHaveClass("max-w-[180px]");
    await user.hover(trigger);

    expect(
      await screen.findByText("JetBrains Mono", { selector: "span.min-w-0" }),
    ).toBeInTheDocument();
  });

  it("у текста, который растёт по содержимому, нет автоматического размера", async () => {
    const { user } = setup({
      autoSize: true,
      canAutoSize: false,
      fontSize: 18,
    });

    const trigger = screen.getByRole("button", { name: "Размер шрифта" });
    expect(trigger).toHaveTextContent("18");
    await user.click(trigger);
    await screen.findByRole("menuitemradio", { name: "14" });

    expect(
      screen.queryByRole("menuitemradio", { name: "Авто" }),
    ).not.toBeInTheDocument();
  });

  it("при движении камеры двигает панель, не перерисовывая кнопки", () => {
    setup();
    const renders = engine.swatchRenders;
    const moved = { minX: 40, minY: 50, maxX: 60, maxY: 70 };

    moveCamera(moved);

    expect(engine.anchor).toEqual(moved);
    expect(engine.swatchRenders).toBe(renders);
  });

  it("у текстового блока своей ширины размер можно сделать автоматическим", async () => {
    // Раньше «Авто» прятали у любого текста; теперь решает движок (format.canAutoSize).
    const { user } = setup({ autoSize: true, canAutoSize: true }, "text");

    expect(
      screen.getByRole("button", { name: "Размер шрифта" }),
    ).toHaveTextContent("Авто");
    await user.click(screen.getByRole("button", { name: "Размер шрифта" }));
    expect(
      await screen.findByRole("menuitemradio", { name: "Авто" }),
    ).toBeInTheDocument();
  });

  it("у стикера размер можно сделать автоматическим", async () => {
    const { user, apply } = setup({ canAutoSize: true }, "sticky");

    await user.click(screen.getByRole("button", { name: "Размер шрифта" }));
    await user.click(
      await screen.findByRole("menuitemradio", { name: "Авто" }),
    );

    expect(apply).toHaveBeenCalledExactlyOnceWith({
      type: "fontSize",
      size: "auto",
    });
  });
});
