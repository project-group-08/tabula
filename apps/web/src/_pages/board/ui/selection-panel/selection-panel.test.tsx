import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  hexColor,
  type BoardEditor,
  type BoardElement,
  type Box,
} from "apeiro";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/shared/ui/toast";

import { BoardSessionProvider } from "../../model/board-session";
import { SelectionPanel } from "./selection-panel";

type Patch = (element: BoardElement) => Record<string, unknown> | null;

const engine = vi.hoisted(() => ({
  floatingOptions: undefined as unknown,
  anchor: undefined as unknown,
  bounds: { minX: 0, minY: 0, maxX: 10, maxY: 10 } as Box,
  boundsListeners: new Set<() => void>(),
  swatchRenders: 0,
  theme: "light" as "light" | "dark",
  elements: [] as unknown[],
  board: {} as {
    readOnly: boolean;
    text: { editing: string | null };
    selection: {
      ids: string[];
      elements: () => unknown[];
      update: (patch: unknown) => void;
      group: () => void;
      ungroup: () => void;
      delete: () => void;
    };
    elements: {
      crop: (id: string) => void;
      update: (ids: string[], patch: unknown) => void;
    };
    clipboard: { copy: () => void };
    overlay: { cropping: string | null; request: () => void } | null;
  },
}));

// Загрузчик отвечает адресом или отказывает с причиной, как настоящий.
const uploads = vi.hoisted(() => ({ refusal: null as string | null }));
vi.mock("../../api/board-uploader", () => ({
  createBoardUploader:
    (_boardId: string, onFailure: (message: string) => void) =>
    async (file: File) => {
      if (uploads.refusal) {
        onFailure(uploads.refusal);
        throw new Error(uploads.refusal);
      }
      return `https://storage/${file.name}`;
    },
}));

vi.mock("apeiro/react", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useBoard: () => engine.board,
    useBoardState: (select: (editor: BoardEditor) => unknown) =>
      select(engine.board as unknown as BoardEditor),
    useSelectionScreenBounds: () =>
      useSyncExternalStore(
        (onChange) => {
          engine.boundsListeners.add(onChange);
          return () => engine.boundsListeners.delete(onChange);
        },
        () => engine.bounds,
      ),
    useFloating: (anchor: unknown, options: unknown) => {
      engine.anchor = anchor;
      engine.floatingOptions = options;
      return { ref: () => {}, style: {} };
    },
    useBoardTheme: () => engine.theme,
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

const session = {
  boardId: "board-1",
  role: "editor",
  readOnly: false,
  user: { id: 1, name: "Никита" },
} as const;

function moveCamera(bounds: Box) {
  act(() => {
    engine.bounds = bounds;
    for (const listener of engine.boundsListeners) listener();
  });
}

function shape(id: string, type: string, fill: string, stroke = "#18181b") {
  return {
    id,
    type,
    fill: hexColor(fill),
    stroke: hexColor(stroke),
    strokeWidth: 2,
  };
}

function picture(extra: Record<string, unknown> = {}) {
  return {
    id: "img",
    type: "image",
    x: 0,
    y: 0,
    width: 200,
    height: 200,
    rotation: 0,
    fill: 0,
    stroke: 0,
    strokeWidth: 0,
    media: { source: "blob:old", naturalWidth: 200, naturalHeight: 200 },
    ...extra,
  };
}

function setup(
  elements: unknown[],
  {
    readOnly = false,
    editing = null as string | null,
    theme = "light" as "light" | "dark",
  } = {},
) {
  engine.theme = theme;
  engine.elements = elements;
  engine.bounds = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
  engine.swatchRenders = 0;
  engine.board = {
    readOnly,
    text: { editing },
    selection: {
      ids: elements.map((element) => (element as { id: string }).id),
      elements: () => elements,
      update: vi.fn<(patch: unknown) => void>(),
      group: vi.fn<() => void>(),
      ungroup: vi.fn<() => void>(),
      delete: vi.fn<() => void>(),
    },
    elements: {
      crop: vi.fn<(id: string) => void>(),
      update: vi.fn<(ids: string[], patch: unknown) => void>(),
    },
    clipboard: { copy: vi.fn<() => void>() },
    overlay: { cropping: null, request: vi.fn<() => void>() },
  };
  render(
    <BoardSessionProvider value={session}>
      <ToastProvider>
        <SelectionPanel />
      </ToastProvider>
    </BoardSessionProvider>,
  );
  return { user: userEvent.setup(), board: engine.board };
}

describe("SelectionPanel", () => {
  it("не показывается без выделения, при наборе текста и в просмотре", () => {
    setup([]);
    setup([shape("a", "rect", "#ffffff")], { editing: "a" });
    setup([shape("a", "rect", "#ffffff")], { readOnly: true });

    expect(
      screen.queryByRole("group", { name: "Действия с выделением" }),
    ).not.toBeInTheDocument();
  });

  it("у одной фигуры даёт заливку и обводку, без группировки", () => {
    setup([shape("a", "rect", "#ffffff")]);

    expect(screen.getByRole("button", { name: "Заливка" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Обводка" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Сгруппировать" }),
    ).not.toBeInTheDocument();
  });

  it("отмечает общий цвет выделения", async () => {
    const { user } = setup([shape("a", "rect", "#bbf7d0")]);

    await user.click(screen.getByRole("button", { name: "Заливка" }));

    expect(
      await screen.findByRole("radio", { name: "Светло-зелёный" }),
    ).toBeChecked();
  });

  it("показывает чёрный, серый и белый отдельной строкой над цветами", async () => {
    const { user } = setup([shape("a", "rect", "#ffffff")]);

    await user.click(screen.getByRole("button", { name: "Заливка" }));

    const group = await screen.findByRole("group", { name: "Заливка" });
    const rows = [...group.querySelectorAll<HTMLElement>("[data-color-group]")];
    expect(rows.map((row) => row.dataset.colorGroup)).toEqual([
      "neutrals",
      "colors",
    ]);
    const [neutrals, colors] = rows.map((row) =>
      within(row)
        .getAllByRole("radio")
        .map((radio) => radio.getAttribute("aria-label")),
    );
    expect(neutrals).toEqual(["Чёрный", "Серый", "Белый"]);
    expect(colors).toHaveLength(12);
    expect(screen.getByRole("radio", { name: "Белый" })).toBeChecked();
  });

  it("копирует и удаляет через меню", async () => {
    const { user, board } = setup([shape("a", "rect", "#ffffff")]);

    await user.click(screen.getByRole("button", { name: "Ещё действия" }));
    await user.click(
      await screen.findByRole("menuitem", { name: "Копировать" }),
    );
    await user.click(screen.getByRole("button", { name: "Ещё действия" }));
    await user.click(await screen.findByRole("menuitem", { name: "Удалить" }));

    expect(board.clipboard.copy).toHaveBeenCalledOnce();
    expect(board.selection.delete).toHaveBeenCalledOnce();
  });

  it("в тёмной теме показывает цвета так, как их рисует доска", async () => {
    const { user } = setup([shape("a", "rect", "#ffffff")], { theme: "dark" });

    expect(screen.getByRole("button", { name: "Заливка" })).toContainHTML(
      "background-color: rgb(14, 14, 16)",
    );
    await user.click(screen.getByRole("button", { name: "Заливка" }));

    expect(await screen.findByRole("radio", { name: "Тёмный" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Светлый" })).toHaveStyle({
      backgroundColor: "#f4f4f5",
    });
  });

  it("у стикеров в тёмной теме оставляет цвета как есть", async () => {
    const { user } = setup([shape("a", "sticky", "#ffffff")], {
      theme: "dark",
    });

    await user.click(screen.getByRole("button", { name: "Заливка" }));

    expect(await screen.findByRole("radio", { name: "Белый" })).toHaveStyle({
      backgroundColor: "#ffffff",
    });
  });

  it("у группы даёт разгруппировать кнопкой, без цвета и толщины", async () => {
    const { user, board } = setup([
      { ...shape("a", "rect", "#ffffff"), groupId: "g" },
      { ...shape("b", "rect", "#ffffff"), groupId: "g" },
    ]);

    for (const name of [
      "Заливка",
      "Обводка",
      "Толщина линии",
      "Сгруппировать",
    ]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
    await user.click(screen.getByRole("button", { name: "Разгруппировать" }));
    expect(board.selection.ungroup).toHaveBeenCalledOnce();
  });

  it("группирует кнопкой, а в меню группировки нет", async () => {
    const { user, board } = setup([
      shape("a", "rect", "#ffffff"),
      shape("b", "rect", "#ffffff"),
      { ...shape("c", "rect", "#ffffff"), groupId: "g" },
    ]);

    await user.click(screen.getByRole("button", { name: "Сгруппировать" }));
    expect(board.selection.group).toHaveBeenCalledOnce();

    await user.click(screen.getByRole("button", { name: "Ещё действия" }));
    await screen.findByRole("menu");
    expect(
      screen.queryByRole("menuitem", { name: /группировать/i }),
    ).not.toBeInTheDocument();
  });

  it.each([
    ["без группы", undefined],
    ["из группы", "g"],
  ])("у одного элемента %s кнопки группировки нет", (_, groupId) => {
    setup([{ ...shape("a", "rect", "#ffffff"), groupId }]);

    expect(
      screen.queryByRole("button", { name: /группировать/i }),
    ).not.toBeInTheDocument();
  });

  it("меняет толщину линии одного элемента", async () => {
    const { user, board } = setup([
      {
        id: "line",
        type: "connector",
        stroke: hexColor("#18181b"),
        strokeWidth: 2,
      },
    ]);

    expect(
      screen.queryByRole("button", { name: "Заливка" }),
    ).not.toBeInTheDocument();
    const trigger = screen.getByRole("button", { name: "Толщина линии" });
    expect(trigger).toHaveTextContent("2 px");
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitemradio", { name: "8 px" }),
    );

    const patch = vi.mocked(board.selection.update).mock.calls[0]?.[0] as Patch;
    expect(patch(engine.elements[0] as BoardElement)).toEqual({
      strokeWidth: 8,
    });
  });

  it("меняет заливку одного элемента", async () => {
    const { user, board } = setup([shape("a", "sticky", "#fef3c7")]);

    await user.click(screen.getByRole("button", { name: "Заливка" }));
    await user.click(await screen.findByRole("radio", { name: "Синий" }));

    const patch = vi.mocked(board.selection.update).mock.calls[0]?.[0] as Patch;
    expect(patch(engine.elements[0] as BoardElement)).toEqual({
      fill: hexColor("#2563eb"),
    });
  });

  it("держится у элемента на расстоянии подсказки", () => {
    setup([shape("a", "rect", "#ffffff")]);

    expect(engine.floatingOptions).toEqual({ gap: 8 });
  });

  it("при движении камеры двигает панель, не перерисовывая кнопки", () => {
    setup([shape("a", "rect", "#ffffff")]);
    const renders = engine.swatchRenders;
    const moved = { minX: 40, minY: 50, maxX: 60, maxY: 70 };

    moveCamera(moved);

    expect(engine.anchor).toEqual(moved);
    expect(engine.swatchRenders).toBe(renders);
  });

  describe("стрелка", () => {
    function arrow() {
      return {
        ...shape("c", "connector", "#ffffff"),
        route: "straight",
        startCap: "none",
        endCap: "arrow",
        dash: "solid",
      };
    }

    it("показывает вид стрелки, обводку и толщину, без заливки", () => {
      setup([arrow()]);

      for (const name of [
        "Начало стрелки: Без наконечника",
        "Конец стрелки: Стрелка",
        "Вид линии: Прямая",
        "Стиль линии: Сплошная",
        "Развернуть стрелку",
        "Обводка",
        "Толщина линии",
      ]) {
        expect(screen.getByRole("button", { name })).toBeInTheDocument();
      }
      expect(
        screen.queryByRole("button", { name: "Заливка" }),
      ).not.toBeInTheDocument();
    });

    it.each([
      ["Начало стрелки: Без наконечника", "Ромб", { startCap: "diamond" }],
      ["Конец стрелки: Стрелка", "Треугольник", { endCap: "triangle" }],
      ["Вид линии: Прямая", "Ломаная", { route: "elbow" }],
      ["Стиль линии: Сплошная", "Пунктир", { dash: "dashed" }],
    ])("«%s» → «%s»", async (trigger, option, expected) => {
      const { user, board } = setup([arrow()]);

      await user.click(screen.getByRole("button", { name: trigger }));
      await user.click(
        await screen.findByRole("menuitemradio", { name: option }),
      );

      const patch = vi.mocked(board.selection.update).mock
        .calls[0]?.[0] as Patch;
      expect(patch(engine.elements[0] as BoardElement)).toEqual(expected);
    });

    it("разворачивает стрелку", async () => {
      const { user, board } = setup([arrow()]);

      await user.click(
        screen.getByRole("button", { name: "Развернуть стрелку" }),
      );

      const patch = vi.mocked(board.selection.update).mock
        .calls[0]?.[0] as Patch;
      expect(patch(engine.elements[0] as BoardElement)).toEqual({
        startCap: "arrow",
        endCap: "none",
      });
    });

    it("у фигуры блока стрелки нет", () => {
      setup([shape("a", "rect", "#ffffff")]);

      expect(
        screen.queryByRole("button", { name: "Развернуть стрелку" }),
      ).not.toBeInTheDocument();
    });
  });

  describe("изображение", () => {
    it("отмечает текущий режим, без заливки и обводки", () => {
      setup([picture({ imageFit: "fit" })]);

      const modes = within(
        screen.getByRole("group", { name: "Масштаб изображения" }),
      );
      expect(modes.getByRole("button", { name: "Вписать" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(modes.getByRole("button", { name: "Заполнить" })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
      expect(
        screen.queryByRole("button", { name: "Заливка" }),
      ).not.toBeInTheDocument();
    });

    it("у нескольких изображений кнопок изображения нет", () => {
      setup([picture(), { ...picture(), id: "img2" }]);

      expect(
        screen.queryByRole("button", { name: "Заменить" }),
      ).not.toBeInTheDocument();
    });

    it("кнопка обрезки включает режим обрезки движка", async () => {
      const { user, board } = setup([picture()]);

      await user.click(screen.getByRole("button", { name: "Обрезать" }));

      expect(board.elements.crop).toHaveBeenCalledWith("img");
    });

    it("меняет режим на fit кнопкой", async () => {
      const { user, board } = setup([picture()]);

      await user.click(screen.getByRole("button", { name: "Вписать" }));

      const [ids, patch] = vi.mocked(board.elements.update).mock.calls[0] ?? [];
      expect(ids).toEqual(["img"]);
      expect((patch as Patch)(engine.elements[0] as BoardElement)).toEqual({
        imageFit: "fit",
        x: 0,
        y: 0,
        width: 200,
        height: 200,
      });
      expect(board.elements.crop).not.toHaveBeenCalled();
    });

    it.each(["Заполнить", "Вписать"])(
      "кнопка «%s» выключает режим обрезки",
      async (name) => {
        const { user, board } = setup([picture({ imageFit: "crop" })]);
        const overlay = board.overlay;
        if (overlay === null) throw new Error("нет оверлея");
        overlay.cropping = "img";

        await user.click(screen.getByRole("button", { name }));

        expect(overlay.cropping).toBeNull();
        expect(overlay.request).toHaveBeenCalled();
      },
    );

    it("заменяет файл выбранной картинкой", async () => {
      vi.stubGlobal(
        "createImageBitmap",
        vi.fn(async () => ({ width: 300, height: 100, close: () => {} })),
      );
      const { user, board } = setup([picture()]);
      const file = new File(["x"], "cat.png", { type: "image/png" });

      await user.upload(screen.getByTestId("image-replace-input"), file);

      await vi.waitFor(() => expect(board.elements.update).toHaveBeenCalled());
      const [ids, patch] = vi.mocked(board.elements.update).mock.calls[0] ?? [];
      expect(ids).toEqual(["img"]);
      expect((patch as Patch)(engine.elements[0] as BoardElement)).toEqual({
        media: {
          source: "https://storage/cat.png",
          mime: "image/png",
          name: "cat.png",
          naturalWidth: 300,
          naturalHeight: 100,
        },
      });
      vi.unstubAllGlobals();
    });

    it("сообщает, если файл не картинка", async () => {
      vi.stubGlobal(
        "createImageBitmap",
        vi.fn(async () => {
          throw new DOMException("bad", "InvalidStateError");
        }),
      );
      const { user, board } = setup([picture()]);

      await user.upload(
        screen.getByTestId("image-replace-input"),
        new File(["x"], "broken.png", { type: "image/png" }),
      );

      expect(
        await screen.findByText("Не удалось заменить изображение"),
      ).toBeInTheDocument();
      expect(board.elements.update).not.toHaveBeenCalled();
      vi.unstubAllGlobals();
    });

    it("называет причину, если файл не загрузился", async () => {
      vi.stubGlobal(
        "createImageBitmap",
        vi.fn(async () => ({ width: 300, height: 100, close: () => {} })),
      );
      uploads.refusal = "Картинка больше 10 МБ";
      const { user, board } = setup([picture()]);

      await user.upload(
        screen.getByTestId("image-replace-input"),
        new File(["x"], "huge.png", { type: "image/png" }),
      );

      expect(
        await screen.findByText("Картинка больше 10 МБ"),
      ).toBeInTheDocument();
      expect(screen.queryByText("Файл не похож на картинку")).toBeNull();
      expect(board.elements.update).not.toHaveBeenCalled();
      uploads.refusal = null;
      vi.unstubAllGlobals();
    });
  });
});
