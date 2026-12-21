import { expect, it } from "vitest";

import { parseByteRange } from "../src/modules/files/byte-range.js";

it("разбирает диапазон с концом, без конца и последние байты", () => {
  expect(parseByteRange("bytes=2-5", 8)).toEqual({ start: 2, end: 5 });
  expect(parseByteRange("bytes=6-", 8)).toEqual({ start: 6, end: 7 });
  expect(parseByteRange("bytes=-3", 8)).toEqual({ start: 5, end: 7 });
});

it("обрезает конец по размеру файла", () => {
  expect(parseByteRange("bytes=4-100", 8)).toEqual({ start: 4, end: 7 });
  expect(parseByteRange("bytes=-100", 8)).toEqual({ start: 0, end: 7 });
});

it("считает недостижимым диапазон за концом файла и пустой хвост", () => {
  expect(parseByteRange("bytes=8-", 8)).toBe("unsatisfiable");
  expect(parseByteRange("bytes=-0", 8)).toBe("unsatisfiable");
});

it("отдаёт файл целиком без заголовка, при нескольких диапазонах и непонятной записи", () => {
  expect(parseByteRange(undefined, 8)).toBeNull();
  expect(parseByteRange("bytes=0-1,4-5", 8)).toBeNull();
  expect(parseByteRange("bytes=5-2", 8)).toBeNull();
  expect(parseByteRange("bytes=-", 8)).toBeNull();
  expect(parseByteRange("items=0-1", 8)).toBeNull();
  expect(parseByteRange(`bytes=${"9".repeat(30)}-`, 8)).toBeNull();
});
