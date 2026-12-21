import { hexColor, type BoardThemeName } from "apeiro";

import type { ColorPickerOption } from "@/shared/ui/color-picker";

type BoardColor = ColorPickerOption & { darkLabel?: string };

// Шесть оттенков в два ряда, столбец — один оттенок. Сверху пастель для стикеров и
// заливки: на ней хорошо читается тёмный текст; жёлтый — цвет нового стикера в движке.
// Снизу насыщенные цвета одного уровня для обводки, стрелок и текста на белом.
const boardColors: readonly BoardColor[] = [
  { value: "light-red", color: "#fecaca", label: "Светло-красный" },
  { value: "light-orange", color: "#fed7aa", label: "Светло-оранжевый" },
  { value: "light-yellow", color: "#fff9b1", label: "Светло-жёлтый" },
  { value: "light-green", color: "#bbf7d0", label: "Светло-зелёный" },
  { value: "light-blue", color: "#bfdbfe", label: "Светло-синий" },
  { value: "light-violet", color: "#ddd6fe", label: "Светло-фиолетовый" },
  { value: "red", color: "#dc2626", label: "Красный" },
  { value: "orange", color: "#ea580c", label: "Оранжевый" },
  { value: "yellow", color: "#eab308", label: "Жёлтый" },
  { value: "green", color: "#16a34a", label: "Зелёный" },
  { value: "blue", color: "#2563eb", label: "Синий" },
  { value: "violet", color: "#7c3aed", label: "Фиолетовый" },
];

// Чёрный и белый — цвета фигур по умолчанию в движке; в пикере они отдельной строкой.
const boardNeutrals: readonly BoardColor[] = [
  { value: "black", color: "#18181b", label: "Чёрный", darkLabel: "Светлый" },
  { value: "gray", color: "#71717a", label: "Серый" },
  { value: "white", color: "#ffffff", label: "Белый", darkLabel: "Тёмный" },
];

const darkBoardColors: ReadonlyMap<string, string> = new Map([
  ["#ffffff", "#0e0e10"],
  ["#18181b", "#f4f4f5"],
  ["#f4f4f5", "#1c1c1f"],
  ["#71717a", "#a1a1aa"],
  ["#1f2937", "#f4f4f5"],
]);

export function drawnColor(hex: string, theme: BoardThemeName) {
  if (theme !== "dark") return hex;
  return darkBoardColors.get(hex.toLowerCase()) ?? hex;
}

export function packedToHex(color: number) {
  return `#${(color >>> 8).toString(16).padStart(6, "0")}`;
}

const palette = [...boardNeutrals, ...boardColors];

function pickerOptions(
  colors: readonly BoardColor[],
  theme: BoardThemeName,
): readonly ColorPickerOption[] {
  return colors.map((option) => ({
    value: option.value,
    color: drawnColor(option.color, theme),
    label: theme === "dark" ? (option.darkLabel ?? option.label) : option.label,
  }));
}

type PaletteOptions = {
  neutrals: readonly ColorPickerOption[];
  colors: readonly ColorPickerOption[];
};

export const paletteOptions: Readonly<Record<BoardThemeName, PaletteOptions>> =
  {
    light: {
      neutrals: pickerOptions(boardNeutrals, "light"),
      colors: pickerOptions(boardColors, "light"),
    },
    dark: {
      neutrals: pickerOptions(boardNeutrals, "dark"),
      colors: pickerOptions(boardColors, "dark"),
    },
  };

const colorByValue: ReadonlyMap<string, number> = new Map(
  palette.map((option) => [option.value, hexColor(option.color)]),
);

const valueByColor: ReadonlyMap<number, string> = new Map(
  palette.map((option) => [hexColor(option.color), option.value]),
);

export function paletteValueOf(color: number | null) {
  return color === null ? "" : (valueByColor.get(color) ?? "");
}

export function paletteColorOf(value: string) {
  return colorByValue.get(value);
}
