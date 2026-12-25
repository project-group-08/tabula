import { isProtectedPathname, routes } from "@/shared/routes";

const storageKey = "tabula:auth-return-path";
const lifetime = 30 * 60 * 1000;

export function saveAuthReturnPath(pathname: string) {
  try {
    if (!isProtectedPathname(pathname)) {
      window.localStorage.removeItem(storageKey);
      return;
    }
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({ pathname, savedAt: Date.now() }),
    );
  } catch {
    // Запрет хранилища не должен мешать входу.
  }
}

export function consumeAuthReturnPath(): string {
  try {
    const raw = window.localStorage.getItem(storageKey);
    window.localStorage.removeItem(storageKey);
    if (!raw) return routes.workspaces;

    const saved: unknown = JSON.parse(raw);
    if (
      typeof saved !== "object" ||
      saved === null ||
      !("pathname" in saved) ||
      !isProtectedPathname(saved.pathname) ||
      !("savedAt" in saved) ||
      typeof saved.savedAt !== "number" ||
      !Number.isFinite(saved.savedAt)
    )
      return routes.workspaces;

    const age = Date.now() - saved.savedAt;
    return age >= 0 && age < lifetime ? saved.pathname : routes.workspaces;
  } catch {
    return routes.workspaces;
  }
}
