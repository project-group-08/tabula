import { useId } from "react";

export type ColorPickerOption = {
  value: string;
  color: string;
  label: string;
};

export type ColorPickerProps = {
  label: string;
  options: readonly ColorPickerOption[];
  // Чёрный, белый и серые: отдельной строкой над цветами, их ищут чаще всего.
  neutrals?: readonly ColorPickerOption[];
  value: string;
  onValueChange: (value: string) => void;
};

export function ColorPicker({
  label,
  options,
  neutrals = [],
  value,
  onValueChange,
}: ColorPickerProps) {
  const name = useId();
  // Все кружки — одна группа радиокнопок: стрелки ходят и по серым, и по цветам.
  const swatch = (option: ColorPickerOption) => (
    <input
      key={option.value}
      type="radio"
      name={name}
      value={option.value}
      aria-label={option.label}
      title={option.label}
      checked={value === option.value}
      onChange={() => onValueChange(option.value)}
      style={{ backgroundColor: option.color }}
      className="border-border m-0 size-[24px] cursor-pointer appearance-none rounded-full border checked:shadow-[0_0_0_2px_var(--color-background),0_0_0_4px_var(--color-accent)] focus-visible:shadow-[var(--shadow-focus)] focus-visible:outline-2 focus-visible:outline-transparent motion-safe:transition-transform motion-safe:duration-150 motion-safe:hover:scale-110 forced-colors:appearance-auto forced-colors:focus-visible:shadow-none forced-colors:focus-visible:outline-[Highlight]"
    />
  );

  return (
    <div className="border-border bg-background box-border w-max max-w-full min-w-0 rounded-[var(--radius-md)] border p-[var(--space-12)] shadow-[var(--shadow-floating)]">
      <fieldset className="m-0 flex min-w-0 flex-col gap-[var(--space-12)] border-0 p-0">
        <legend className="sr-only">{label}</legend>
        <span
          aria-hidden="true"
          className="text-muted-foreground min-w-0 [overflow-wrap:anywhere] [font:var(--type-caption)]"
        >
          {label}
        </span>
        {neutrals.length > 0 && (
          <div
            data-color-group="neutrals"
            className="border-border flex flex-wrap gap-[var(--space-8)] border-b pb-[var(--space-12)]"
          >
            {neutrals.map(swatch)}
          </div>
        )}
        <div
          data-color-group="colors"
          className="flex max-w-[calc(6*24px+5*var(--space-8))] min-w-0 flex-wrap gap-[var(--space-8)]"
        >
          {options.map(swatch)}
        </div>
      </fieldset>
    </div>
  );
}
