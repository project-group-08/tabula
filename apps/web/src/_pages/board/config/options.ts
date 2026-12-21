import type { LucideIcon } from "lucide-react";

export type LabeledOption<Value extends string> = {
  value: Value;
  label: string;
};

export type IconOption<Value extends string> = LabeledOption<Value> & {
  icon: LucideIcon;
  shortcut?: string;
};
