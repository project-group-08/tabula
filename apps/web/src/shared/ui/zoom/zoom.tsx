"use client";

import { Minus, Plus } from "lucide-react";
import { twMerge } from "tailwind-merge";

import { IconButton } from "../icon-button";
import { Tooltip } from "../tooltip";
import { ZoomMenu, type ZoomMenuProps } from "../zoom-menu";

export type ZoomProps = Omit<ZoomMenuProps, "trigger"> & {
  canZoomIn: boolean;
  canZoomOut: boolean;
  className?: string;
};

export const Zoom = ({
  canZoomIn,
  canZoomOut,
  className,
  ...menu
}: ZoomProps) => {
  return (
    <fieldset
      aria-label="Масштаб"
      className={twMerge(
        "border-border bg-background text-foreground m-0 box-border inline-flex items-center gap-[4px] rounded-[var(--radius-md)] border p-[3px]",
        className,
      )}
    >
      <Tooltip label="Уменьшить" shortcut="Ctrl −">
        <IconButton
          aria-label="Уменьшить"
          className="text-foreground size-[36px]"
          disabled={!canZoomOut}
          onClick={menu.onZoomOut}
        >
          <Minus size={16} strokeWidth={2} />
        </IconButton>
      </Tooltip>
      <ZoomMenu
        {...menu}
        trigger={
          <button
            type="button"
            aria-label={`Масштаб ${menu.zoomPercent}%`}
            className="text-foreground hover:bg-muted-hover data-[popup-open]:bg-muted box-border inline-flex h-[36px] min-w-[64px] cursor-pointer items-center justify-center rounded-[var(--radius-sm)] border-0 bg-transparent px-[6px] tabular-nums [font:var(--type-label)] focus-visible:shadow-[var(--shadow-focus)] focus-visible:outline-2 focus-visible:outline-transparent"
          >
            {menu.zoomPercent}%
          </button>
        }
      />
      <Tooltip label="Увеличить" shortcut="Ctrl +">
        <IconButton
          aria-label="Увеличить"
          className="text-foreground size-[36px]"
          disabled={!canZoomIn}
          onClick={menu.onZoomIn}
        >
          <Plus size={16} strokeWidth={2} />
        </IconButton>
      </Tooltip>
    </fieldset>
  );
};
