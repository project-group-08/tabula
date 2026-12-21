import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

import { expect, it } from "vitest";

import { isProtectedPathname } from "@/shared/routes";

const app = resolve("app");

it("подключает Guard только через layout защищённой группы", () => {
  expect(readFileSync(resolve(app, "(app)/layout.tsx"), "utf8")).toContain(
    "ProtectedLayout as default",
  );
  expect(
    readFileSync(resolve("src/_app/layouts/root-layout.tsx"), "utf8"),
  ).not.toMatch(/ProtectedLayout|AuthGuard/);
  const publicPages = [
    "(marketing)/page.tsx",
    "(auth)/auth/confirm/page.tsx",
    "b/[boardId]/page.tsx",
  ];
  for (const page of publicPages) {
    expect(existsSync(resolve(app, page))).toBe(true);
    const segments = page.split("/");
    segments.pop();
    const layouts = Array.from({ length: segments.length + 1 }, (_, depth) => {
      const path = [...segments.slice(0, depth), "layout.tsx"].join("/");
      return resolve(app, path);
    }).filter((layout) => existsSync(layout));
    for (const layout of layouts) {
      expect(readFileSync(layout, "utf8")).not.toMatch(
        /ProtectedLayout|AuthGuard/,
      );
    }
  }
});

it("согласует список возврата с существующими защищёнными страницами", () => {
  const pages = readdirSync(resolve(app, "(app)"), { recursive: true })
    .filter((entry) => typeof entry === "string")
    .map((entry) => entry.replaceAll("\\", "/"))
    .filter((entry) => entry.endsWith("/page.tsx"))
    .sort();
  expect(pages).toEqual([
    "w/[workspaceId]/members/page.tsx",
    "w/[workspaceId]/page.tsx",
    "w/[workspaceId]/settings/page.tsx",
    "w/[workspaceId]/trash/page.tsx",
    "w/page.tsx",
  ]);
  for (const page of pages) {
    const pathname = `/${page.slice(0, -"/page.tsx".length)}`.replace(
      "[workspaceId]",
      "8aee5cc0-dedf-4ced-8f91-79c2fd3bbf34",
    );
    expect(isProtectedPathname(pathname)).toBe(true);
  }
  expect(isProtectedPathname("/auth/confirm")).toBe(false);
  expect(isProtectedPathname("/b/board-id")).toBe(false);
});

it("держит сайдбар пространства в общем layout, а не в страницах", () => {
  expect(readFileSync(resolve(app, "(app)/w/layout.tsx"), "utf8")).toContain(
    "WorkspaceLayout as default",
  );
  const slices = [
    "workspaces",
    "workspace",
    "trash",
    "workspace-members",
    "workspace-settings",
  ];
  for (const slice of slices) {
    const root = resolve("src/_pages", slice);
    const files = readdirSync(root, { recursive: true })
      .filter((entry) => typeof entry === "string")
      .filter((entry) => /\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry));
    for (const file of files) {
      expect(readFileSync(resolve(root, file), "utf8")).not.toContain(
        "@/widgets/app-shell",
      );
    }
  }
});
