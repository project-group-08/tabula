// PostgreSQL не хранит нулевой символ в тексте: такую строку отклоняем ещё на входе.
export function hasNoNullChar(text: string) {
  return !text.includes("\0");
}
