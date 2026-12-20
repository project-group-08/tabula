"use client";

import {
  FONT_FAMILIES,
  type TextFormatCommand,
  type TextFormatState,
} from "apeiro";
import {
  useBoard,
  useBoardState,
  useFloating,
  useTextEditing,
} from "apeiro/react";
import { memo } from "react";

import {
  Menu,
  MenuContent,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@/shared/ui/menu";
import {
  CompactValueButton,
  SelectionToolbar,
} from "@/shared/ui/selection-toolbar";
import { Separator } from "@/shared/ui/separator";
import { ToolButton } from "@/shared/ui/tool-button";
import { Tooltip } from "@/shared/ui/tooltip";

import { floatingToolbarOptions } from "../../config/board";
import { unthemedTypes } from "../../config/element-types";
import type { IconOption } from "../../config/options";
import { fontSizes, textAligns, textStyles } from "../../config/text-format";
import { ColorSwatch } from "../color-swatch/color-swatch";

type FontSize = Extract<TextFormatCommand, { type: "fontSize" }>["size"];

export function TextPanel() {
  const editing = useTextEditing();
  const { ref, style } = useFloating(editing?.bounds, floatingToolbarOptions);

  if (!editing) return null;

  return (
    <SelectionToolbar
      aria-label="Форматирование текста"
      data-ap-text-controls=""
      ref={ref}
      style={style}
    >
      <FormatControls elementId={editing.id} format={editing.format} />
    </SelectionToolbar>
  );
}

const FormatControls = memo(function FormatControls({
  elementId,
  format,
}: {
  elementId: string;
  format: TextFormatState;
}) {
  const board = useBoard();
  const elementType = useElementType(elementId);
  const apply = (command: TextFormatCommand) => board.text.apply(command);

  return (
    <>
      <FontMenu
        font={format.font}
        onChange={(font) => apply({ type: "font", font })}
      />
      <FontSizeMenu
        size={format.fontSize}
        auto={format.autoSize}
        // Движок знает, есть ли у текста своя рамка: у текста, который растёт по
        // содержимому, «Авто» заполнять нечего, а у текстового блока с шириной — есть.
        canAutoSize={format.canAutoSize}
        onChange={(size) => apply({ type: "fontSize", size })}
      />
      <Separator orientation="vertical" decorative />
      {textStyles.map((option) => (
        <FormatButton
          key={option.value}
          option={option}
          selected={format[option.value]}
          onClick={() => apply({ type: "toggle", style: option.value })}
        />
      ))}
      <Separator orientation="vertical" decorative />
      {textAligns.map((option) => (
        <FormatButton
          key={option.value}
          option={option}
          selected={format.align === option.value}
          onClick={() => apply({ type: "align", align: option.value })}
        />
      ))}
      <Separator orientation="vertical" decorative />
      <ColorSwatch
        label="Цвет текста"
        color={format.color}
        unthemed={elementType !== undefined && unthemedTypes.has(elementType)}
        onChange={(color) => apply({ type: "color", color })}
      />
    </>
  );
});

function useElementType(id: string) {
  return useBoardState((editor) => editor.scene.get(id)?.type);
}

function FontMenu({
  font,
  onChange,
}: {
  font: string | null;
  onChange: (font: string) => void;
}) {
  const label =
    FONT_FAMILIES.find((family) => family.id === font)?.label ?? "Шрифт";

  return (
    <Menu>
      <Tooltip label={label}>
        <MenuTrigger
          render={
            <CompactValueButton
              aria-label="Шрифт"
              value={label}
              className="max-w-[180px] min-w-0 [&>span]:min-w-0 [&>span]:truncate"
            />
          }
        />
      </Tooltip>
      <MenuContent data-ap-text-controls="" className="w-[200px]">
        <MenuRadioGroup value={font ?? ""} onValueChange={onChange}>
          {FONT_FAMILIES.map((family) => (
            <MenuRadioItem key={family.id} value={family.id}>
              <span style={{ fontFamily: family.css }}>{family.label}</span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}

function FontSizeMenu({
  size,
  auto,
  canAutoSize,
  onChange,
}: {
  size: number | null;
  auto: boolean;
  canAutoSize: boolean;
  onChange: (size: FontSize) => void;
}) {
  const value = auto && canAutoSize ? "auto" : String(size ?? "");

  return (
    <Menu>
      <MenuTrigger
        render={
          <CompactValueButton
            aria-label="Размер шрифта"
            value={fontSizeLabel(value)}
          />
        }
      />
      <MenuContent data-ap-text-controls="" className="w-[120px]">
        <MenuRadioGroup
          value={value}
          onValueChange={(next) =>
            onChange(next === "auto" ? "auto" : Number(next))
          }
        >
          {canAutoSize && <MenuRadioItem value="auto">Авто</MenuRadioItem>}
          {fontSizes.map((option) => (
            <MenuRadioItem key={option} value={String(option)}>
              {option}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}

function fontSizeLabel(value: string) {
  if (value === "auto") return "Авто";
  return value === "" ? "—" : value;
}

function FormatButton<Value extends string>({
  option,
  selected,
  onClick,
}: {
  option: IconOption<Value>;
  selected: boolean;
  onClick: () => void;
}) {
  const Icon = option.icon;

  return (
    <ToolButton
      aria-label={option.label}
      selected={selected}
      className="size-[32px]"
      onClick={onClick}
    >
      <Icon size={16} strokeWidth={2} />
    </ToolButton>
  );
}
