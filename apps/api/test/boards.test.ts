import "reflect-metadata";
import { randomBytes } from "node:crypto";

import { Test } from "@nestjs/testing";
import { afterEach, expect, it, vi } from "vitest";

import { AppModule } from "../src/app.module.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

const accessToken = randomBytes(32).toString("base64url");
const workspaceId = "8aee5cc0-dedf-4ced-8f91-79c2fd3bbf34";
const boardId = "97c64a2d-c26a-4f4a-9bcb-68f822dd1a45";

function mockDatabase() {
  return {
    session: {
      findUnique: vi
        .fn<
          () => Promise<{
            user: { id: number; username: string; email: string };
          } | null>
        >()
        .mockResolvedValue({
          user: { id: 1, username: "Никита", email: "user@example.test" },
        }),
    },
    workspaceMember: {
      findUnique: vi
        .fn<
          () => Promise<{
            user_id: number;
            role: "owner" | "editor" | "viewer";
          } | null>
        >()
        .mockResolvedValue({ user_id: 1, role: "owner" }),
    },
    board: {
      findMany: vi
        .fn<
          () => Promise<
            {
              id: string;
              title: string;
              updated_at: Date;
              deleted_at: Date | null;
            }[]
          >
        >()
        .mockResolvedValue([]),
    },
  };
}

async function setup(database: ReturnType<typeof mockDatabase>) {
  vi.stubEnv("REDIS_URL", "");
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService)
    .useValue(database)
    .compile();

  const app = module.createNestApplication({ logger: false });
  app.setGlobalPrefix("api");
  await app.listen(0, "127.0.0.1");
  const url = await app.getUrl();

  return {
    close: () => app.close(),
    request: (path: string, method: string, cookie = true) =>
      fetch(`${url}/api${path}`, {
        method,
        headers: cookie ? { Cookie: `tabula_access=${accessToken}` } : {},
      }),
  };
}

let app: Awaited<ReturnType<typeof setup>> | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
  vi.unstubAllEnvs();
});

it("возвращает только доски из корзины участнику workspace", async () => {
  const database = mockDatabase();
  const deletedAt = new Date("2026-12-09T10:00:00.000Z");
  const updatedAt = new Date("2026-12-09T09:00:00.000Z");
  database.board.findMany.mockResolvedValue([
    {
      id: boardId,
      title: "Архивная доска",
      updated_at: updatedAt,
      deleted_at: deletedAt,
    },
  ]);
  app = await setup(database);

  const response = await app.request(
    `/workspaces/${workspaceId}/boards/trash`,
    "GET",
  );

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    boards: [
      {
        id: boardId,
        title: "Архивная доска",
        deletedAt: deletedAt.toISOString(),
      },
    ],
  });
  expect(database.board.findMany).toHaveBeenCalledWith({
    where: { workspace_id: workspaceId, deleted_at: { not: null } },
    orderBy: { deleted_at: "desc" },
    select: {
      id: true,
      title: true,
      deleted_at: true,
    },
  });
});

it("не возвращает корзину пользователю без членства в workspace", async () => {
  const database = mockDatabase();
  database.workspaceMember.findUnique.mockResolvedValue(null);
  app = await setup(database);

  const response = await app.request(
    `/workspaces/${workspaceId}/boards/trash`,
    "GET",
  );

  expect(response.status).toBe(404);
  expect(database.board.findMany).not.toHaveBeenCalled();
});

it("требует access-сессию для просмотра корзины", async () => {
  const database = mockDatabase();
  app = await setup(database);

  const response = await app.request(
    `/workspaces/${workspaceId}/boards/trash`,
    "GET",
    false,
  );

  expect(response.status).toBe(401);
  expect(database.workspaceMember.findUnique).not.toHaveBeenCalled();
});
