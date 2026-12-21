import { expect, it } from "vitest";

import { matchesEntityTag } from "../src/modules/files/entity-tag.js";

it("совпадает с сильным и слабым ETag и с любым из списка", () => {
  expect(matchesEntityTag('"abc"', "abc")).toBe(true);
  expect(matchesEntityTag('W/"abc"', "abc")).toBe(true);
  expect(matchesEntityTag('"x", W/"y", "abc"', "abc")).toBe(true);
  expect(matchesEntityTag(" * ", "abc")).toBe(true);
});

it("не режет список по запятой внутри кавычек", () => {
  expect(matchesEntityTag('"a,b", "c"', "a,b")).toBe(true);
  expect(matchesEntityTag('"a,b"', "a")).toBe(false);
});

it("не совпадает без заголовка, с чужим ETag и без кавычек", () => {
  expect(matchesEntityTag(undefined, "abc")).toBe(false);
  expect(matchesEntityTag('"abd"', "abc")).toBe(false);
  expect(matchesEntityTag("abc", "abc")).toBe(false);
  expect(matchesEntityTag("", "abc")).toBe(false);
});
