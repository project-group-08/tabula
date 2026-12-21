import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { LiveBoard } from "./live-board";

const refresh = vi.hoisted(() => ({
  done: (): void => undefined,
}));

vi.mock("@/shared/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/api")>()),
  refreshSession: () =>
    new Promise<void>((resolve) => {
      refresh.done = resolve;
    }),
}));
vi.mock("./board-canvas", () => ({
  BoardCanvas: ({ onRetry }: { onRetry: () => void }) => (
    <button type="button" onClick={onRetry}>
      Холст
    </button>
  ),
}));
vi.mock("./history/version-preview", () => ({ VersionPreview: () => null }));
vi.mock("./history/history-panel", () => ({ HistoryPanel: () => null }));

const props = {
  boardId: "0b8f2f6c-3f8e-4c41-9a5e-6a3f1c2d4e5f",
  title: "План",
  role: "editor",
  onCanvasChange: () => undefined,
} satisfies Parameters<typeof LiveBoard>[0];

it("не даёт править доску, пока после отказа сервера обновляется сессия", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LiveBoard {...props} />
    </QueryClientProvider>,
  );

  await userEvent.click(screen.getByRole("button", { name: "Холст" }));

  expect(screen.getByText("Холст").closest("[inert]")).not.toBeNull();
  refresh.done();
  await vi.waitFor(() =>
    expect(screen.getByText("Холст").closest("[inert]")).toBeNull(),
  );
});
