import { expect, it } from "vitest";

import { isProtectedPathname } from "./protected";
import { routes } from "./routes";

const workspaceId = "8aee5cc0-dedf-4ced-8f91-79c2fd3bbf34";

it("строит адреса разделов пространства", () => {
  expect(routes.workspace(workspaceId)).toBe(`/w/${workspaceId}`);
  expect(routes.workspace(workspaceId, "trash")).toBe(
    `/w/${workspaceId}/trash`,
  );
  expect(routes.workspace(workspaceId, "members")).toBe(
    `/w/${workspaceId}/members`,
  );
  expect(routes.workspace(workspaceId, "settings")).toBe(
    `/w/${workspaceId}/settings`,
  );
});

it("разрешает возврат только на существующие страницы пространства", () => {
  for (const section of ["boards", "members", "settings", "trash"] as const) {
    expect(isProtectedPathname(routes.workspace(workspaceId, section))).toBe(
      true,
    );
  }
  expect(isProtectedPathname("/w/не-uuid")).toBe(false);
  expect(isProtectedPathname(`/w/${workspaceId}/`)).toBe(false);
  expect(isProtectedPathname(`/w/${workspaceId}/boards`)).toBe(false);
  expect(isProtectedPathname(`/w/${workspaceId}/trash/x`)).toBe(false);
  expect(isProtectedPathname(`/w/${workspaceId}?next=/x`)).toBe(false);
  expect(isProtectedPathname(`//evil.example/w/${workspaceId}`)).toBe(false);
});
