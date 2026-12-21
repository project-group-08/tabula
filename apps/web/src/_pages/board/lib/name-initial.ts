// Буква для аватара, когда фото нет. Array.from, а не [0]: эмодзи и составные символы
// занимают в строке две позиции.
export function nameInitial(name: string) {
  return Array.from(name.trim())[0]?.toUpperCase() ?? "?";
}
