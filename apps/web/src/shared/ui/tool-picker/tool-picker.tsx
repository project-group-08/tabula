"use client";

import { useMemo, type ComponentType } from "react";

import { MenuRadioGroup, MenuRadioItem } from "../menu";
import { ToolButton } from "../tool-button";
import { ToolGroup } from "../tool-group";
import { Tooltip } from "../tooltip";

export type ToolPickerOption<Value extends string = string> = {
  readonly value: Value;
  readonly label: string;
  readonly icon: ComponentType<{ size?: number; strokeWidth?: number }>;
  readonly shortcut?: string;
};

export type ToolPickerProps<Value extends string> = {
  label: string;
  options: Readonly<Record<string, ToolPickerOption<Value>>>;
  value: Value;
  disabled?: boolean;
  onValueChange: (value: Value) => void;
};

export function ToolPicker<Value extends string>({
  label,
  options,
  value,
  disabled = false,
  onValueChange,
}: ToolPickerProps<Value>) {
  const items = useMemo(() => Object.values(options), [options]);
  const selectedOption = items.find((option) => option.value === value);
  const currentOption = selectedOption ?? items[0];
  if (!currentOption) return null;

  const {
    value: currentValue,
    label: currentLabel,
    icon: Icon,
    shortcut,
  } = currentOption;
  const selected = selectedOption !== undefined;
  const selectCurrent = () => onValueChange(currentValue);

  const selectOption = (nextValue: string) => {
    const nextOption = items.find((option) => option.value === nextValue);
    if (nextOption) onValueChange(nextOption.value);
  };

  if (items.length === 1) {
    return (
      <Tooltip label={currentLabel} shortcut={shortcut}>
        <ToolButton
          aria-label={currentLabel}
          selected={selected}
          disabled={disabled}
          onClick={selectCurrent}
        >
          <Icon size={16} strokeWidth={2} />
        </ToolButton>
      </Tooltip>
    );
  }

  return (
    <ToolGroup
      label={currentLabel}
      menuLabel={label}
      icon={<Icon size={16} strokeWidth={2} />}
      selected={selected}
      disabled={disabled}
      tooltip
      shortcut={shortcut}
      onSelect={selectCurrent}
    >
      <MenuRadioGroup
        value={selectedOption?.value ?? ""}
        onValueChange={selectOption}
      >
        {items.map(
          ({
            value: itemValue,
            label: itemLabel,
            icon: ItemIcon,
            shortcut,
          }) => (
            <MenuRadioItem
              key={itemValue}
              value={itemValue}
              icon={<ItemIcon size={16} strokeWidth={2} />}
              shortcut={shortcut}
            >
              {itemLabel}
            </MenuRadioItem>
          ),
        )}
      </MenuRadioGroup>
    </ToolGroup>
  );
}
