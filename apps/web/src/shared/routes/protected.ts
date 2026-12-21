import { routes } from "./routes";

const protectedPathnames: ReadonlySet<string> = new Set([routes.workspaces]);
const workspacePathname =
  /^\/w\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:\/(?:members|settings|trash))?$/;

export function isProtectedPathname(pathname: unknown): pathname is string {
  return (
    typeof pathname === "string" &&
    (protectedPathnames.has(pathname) || workspacePathname.test(pathname))
  );
}
