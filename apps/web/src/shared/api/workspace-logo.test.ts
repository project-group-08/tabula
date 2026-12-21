// @vitest-environment node
import { QueryClient } from "@tanstack/react-query";
import { HttpResponse, http } from "msw";
import { setupServer } from "msw/node";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from "vitest";

import { ApiRequestError } from "./http";
import { deleteWorkspaceLogo, uploadWorkspaceLogo } from "./workspaces";

const workspaceId = "8aee5cc0-dedf-4ced-8f91-79c2fd3bbf34";
const logoUrl = `/api/workspaces/${workspaceId}/logo/5b1f0c7e-2a43-4d8e-9f61-0c2b7a9e4d13`;

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterAll(() => server.close());
beforeEach(() => {
  const fetch = globalThis.fetch;
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) =>
    fetch(new URL(input, "http://localhost"), init),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  server.resetHandlers();
});

it("отправляет логотип полем file и возвращает его адрес", async () => {
  const sent = vi.fn<(file: { name: string; type: string }) => void>();
  server.use(
    http.put(`*/api/workspaces/${workspaceId}/logo`, async ({ request }) => {
      const file = (await request.formData()).get("file");
      if (file instanceof File) sent({ name: file.name, type: file.type });
      return HttpResponse.json({ logoUrl });
    }),
  );

  await expect(
    uploadWorkspaceLogo(
      new QueryClient(),
      workspaceId,
      new File(["png"], "Логотип.png", { type: "image/png" }),
    ),
  ).resolves.toEqual({ logoUrl });
  expect(sent).toHaveBeenCalledExactlyOnceWith({
    name: "Логотип.png",
    type: "image/png",
  });
});

it("передаёт статус, если сервер не принял логотип", async () => {
  server.use(
    http.put(
      `*/api/workspaces/${workspaceId}/logo`,
      () => new HttpResponse(null, { status: 413 }),
    ),
  );

  await expect(
    uploadWorkspaceLogo(
      new QueryClient(),
      workspaceId,
      new File(["png"], "logo.png", { type: "image/png" }),
    ),
  ).rejects.toEqual(new ApiRequestError(413));
});

it("удаляет логотип запросом DELETE", async () => {
  const removed = vi.fn<() => void>();
  server.use(
    http.delete(`*/api/workspaces/${workspaceId}/logo`, () => {
      removed();
      return new HttpResponse(null, { status: 204 });
    }),
  );

  await deleteWorkspaceLogo(new QueryClient(), workspaceId);

  expect(removed).toHaveBeenCalledOnce();
});
