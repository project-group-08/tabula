"use client";

import { Popover } from "@base-ui/react/popover";
import { useBoardTheme } from "apeiro/react";

import { ColorPicker } from "@/shared/ui/color-picker";
import { ColorSwatchButton } from "@/shared/ui/selection-toolbar";

import {
  drawnColor,
  packedToHex,
  paletteColorOf,
  paletteOptions,
  paletteValueOf,
} from "../../config/palette";

export function ColorSwatch({
  label,
  color,
  unthemed = false,
  onChange,
}: {
  label: string;
  color: number | null;
  unthemed?: boolean;
  onChange: (color: number) => void;
}) {
  const boardTheme = useBoardTheme();
  const theme = unthemed ? "light" : boardTheme;

  return (
    <Popover.Root modal={false}>
      <Popover.Trigger
        render={
          <ColorSwatchButton
            aria-label={label}
            color={
              color === null
                ? "transparent"
                : drawnColor(packedToHex(color), theme)
            }
          />
        }
      />
      <Popover.Portal>
        <Popover.Positioner
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={8}
          className="z-50 outline-none"
        >
          <Popover.Popup data-ap-text-controls="" className="outline-none">
            <ColorPicker
              label={label}
              neutrals={paletteOptions[theme].neutrals}
              options={paletteOptions[theme].colors}
              value={paletteValueOf(color)}
              onValueChange={(value) => {
                const next = paletteColorOf(value);
                if (next !== undefined) onChange(next);
              }}
            />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
