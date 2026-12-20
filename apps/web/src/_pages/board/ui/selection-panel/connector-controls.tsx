"use client";

import { useBoard } from "apeiro/react";
import { ArrowLeftRight } from "lucide-react";
import type { ReactNode } from "react";

import { IconButton } from "@/shared/ui/icon-button";
import {
  Menu,
  MenuContent,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@/shared/ui/menu";
import { Separator } from "@/shared/ui/separator";
import { Tooltip } from "@/shared/ui/tooltip";

import { capKinds, connectorRoutes, lineDashes } from "../../config/connector";
import type { LabeledOption } from "../../config/options";
import {
  swapCaps,
  updateConnector,
  type ConnectorLine,
} from "../../model/selection";
import { CapPreview, DashPreview, RoutePreview } from "./line-previews";

export function ConnectorControls({
  route,
  startCap,
  endCap,
  dash,
}: ConnectorLine) {
  const board = useBoard();
  const update = (line: Partial<ConnectorLine>) =>
    board.selection.update(updateConnector(line));

  return (
    <>
      <OptionMenu
        label="Начало стрелки"
        options={capKinds}
        value={startCap}
        preview={(kind) => <CapPreview kind={kind} side="start" />}
        onChange={(next) => update({ startCap: next })}
      />
      <Tooltip label="Развернуть стрелку">
        <IconButton
          aria-label="Развернуть стрелку"
          className="text-foreground"
          onClick={() => board.selection.update(swapCaps)}
        >
          <ArrowLeftRight size={16} strokeWidth={2} />
        </IconButton>
      </Tooltip>
      <OptionMenu
        label="Конец стрелки"
        options={capKinds}
        value={endCap}
        preview={(kind) => <CapPreview kind={kind} side="end" />}
        onChange={(next) => update({ endCap: next })}
      />
      <Separator orientation="vertical" decorative />
      <OptionMenu
        label="Вид линии"
        options={connectorRoutes}
        value={route}
        preview={(next) => <RoutePreview route={next} />}
        onChange={(next) => update({ route: next })}
      />
      <OptionMenu
        label="Стиль линии"
        options={lineDashes}
        value={dash}
        preview={(next) => <DashPreview dash={next} />}
        onChange={(next) => update({ dash: next })}
      />
    </>
  );
}

function OptionMenu<Value extends string>({
  label,
  options,
  value,
  preview,
  onChange,
}: {
  label: string;
  options: readonly LabeledOption<Value>[];
  value: Value;
  preview: (value: Value) => ReactNode;
  onChange: (value: Value) => void;
}) {
  const current = options.find((option) => option.value === value);
  const title = current ? `${label}: ${current.label}` : label;

  return (
    <Menu>
      <Tooltip label={title}>
        <MenuTrigger
          render={
            <IconButton aria-label={title} className="text-foreground">
              {preview(value)}
            </IconButton>
          }
        />
      </Tooltip>
      <MenuContent className="w-[200px]">
        <MenuRadioGroup value={value} onValueChange={onChange}>
          {options.map((option) => (
            <MenuRadioItem
              key={option.value}
              value={option.value}
              icon={preview(option.value)}
            >
              {option.label}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}
