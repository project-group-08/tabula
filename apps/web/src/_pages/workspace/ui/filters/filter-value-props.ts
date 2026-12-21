export interface FilterValueProps<Value extends string> {
  value: Value;
  onValueChange: (value: Value) => void;
}
