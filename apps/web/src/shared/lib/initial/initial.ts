export function initial(name: string) {
  return Array.from(name.trimStart())[0]?.toLocaleUpperCase("ru") ?? "";
}
