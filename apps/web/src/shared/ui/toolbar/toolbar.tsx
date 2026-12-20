"use client";
import { Fragment, type ReactNode } from "react";
import { twMerge } from "tailwind-merge";

import { Separator } from "../separator";
import { ToolPicker, type ToolPickerProps } from "../tool-picker";

export type ToolbarGroup<Value extends string> = Pick<
  ToolPickerProps<Value>,
  "label" | "options" | "disabled"
> & {
  readonly separatorBefore?: boolean;
};

export type ToolbarProps<Value extends string> = {
  tools: Readonly<Record<string, ToolbarGroup<Value>>>;
  value: Value;
  onValueChange: (value: Value) => void;
  className?: string;
  // Не инструмент, а пояснение в конце панели, например «Просмотр» у наблюдателя.
  trailing?: ReactNode;
};

export function Toolbar<Value extends string>({
  tools,
  value,
  onValueChange,
  className,
  trailing,
}: ToolbarProps<Value>) {
  return (
    <fieldset
      aria-label="Инструменты"
      className={twMerge(
        "border-border bg-background text-foreground m-0 box-border inline-block max-w-full min-w-0 rounded-[var(--radius-md)] border p-[3px]",
        className,
      )}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-[8px]">
        {Object.entries(tools).map(([id, { separatorBefore, ...tools }]) => (
          <Fragment key={id}>
            {separatorBefore && <Separator orientation="vertical" decorative />}
            <ToolPicker
              {...tools}
              value={value}
              onValueChange={onValueChange}
            />
          </Fragment>
        ))}
        {trailing && (
          <>
            <Separator orientation="vertical" decorative />
            {trailing}
          </>
        )}
      </div>
    </fieldset>
  );
}
