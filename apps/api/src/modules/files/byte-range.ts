// Диапазон байтов файла включительно, как в заголовке Content-Range.
export type ByteRange = { start: number; end: number };

// Один диапазон из заголовка Range (RFC 9110). Без заголовка, с несколькими диапазонами
// или с непонятной записью отдаём файл целиком: стандарт это разрешает, а плеерам и
// загрузчикам картинок хватает одного диапазона.
export function parseByteRange(
  header: string | undefined,
  size: number,
): ByteRange | "unsatisfiable" | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? "");
  if (!match) return null;
  const [, first = "", last = ""] = match;
  if (first === "" && last === "") return null;
  const start = first === "" ? null : Number(first);
  const end = last === "" ? null : Number(last);
  if (
    (start !== null && !Number.isSafeInteger(start)) ||
    (end !== null && !Number.isSafeInteger(end))
  ) {
    return null;
  }

  // «bytes=-n»: последние n байт.
  if (start === null) {
    if (end === 0) return "unsatisfiable";
    return { start: Math.max(0, size - (end ?? 0)), end: size - 1 };
  }
  if (end !== null && end < start) return null;
  if (start >= size) return "unsatisfiable";
  return { start, end: Math.min(end ?? size - 1, size - 1) };
}
