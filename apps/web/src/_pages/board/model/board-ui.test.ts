import { expect, it } from "vitest";

import { createBoardUiStore } from "./board-ui";

it("узнаёт своё восстановление и по событию после ответа, и до него", () => {
  const store = createBoardUiStore();

  store.getState().startRestore("v1");
  store.getState().restoreSucceeded();
  expect(store.getState().takeOwnRestore("v1")).toBe(true);
  expect(store.getState().ownRestore).toBeNull();

  store.getState().startRestore("v1");
  expect(store.getState().takeOwnRestore("v1")).toBe(true);
  store.getState().restoreSucceeded();
  expect(store.getState().ownRestore).toBeNull();
  expect(store.getState().takeOwnRestore("v1")).toBe(false);
});

it("после переподключения не принимает чужое восстановление той же версии за своё", () => {
  const store = createBoardUiStore();
  store.getState().startRestore("v1");
  store.getState().restoreSucceeded();

  store.getState().forgetOwnRestore();

  expect(store.getState().takeOwnRestore("v1")).toBe(false);
});
