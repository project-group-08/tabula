export const workspaceSections = [
  "boards",
  "members",
  "settings",
  "trash",
] as const;

export type AuthMode = "login" | "register";
export type WorkspaceSection = (typeof workspaceSections)[number];

class Routes {
  readonly root = "/";
  readonly authConfirm = "/auth/confirm";
  readonly workspaces = "/w";

  auth(mode: AuthMode) {
    return `${this.root}?auth=${mode}`;
  }

  workspace(workspaceId: string, section: WorkspaceSection = "boards") {
    const base = `${this.workspaces}/${encodeURIComponent(workspaceId)}`;
    return section === "boards" ? base : `${base}/${section}`;
  }

  board(boardId: string) {
    return `/b/${encodeURIComponent(boardId)}`;
  }
}

export const routes = new Routes();
