import { randomBytes, randomUUID } from "node:crypto";

import { ConfigService } from "@nestjs/config";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { Test } from "@nestjs/testing";
import {
  CreateInvitesSchema,
  ShareLinkInputSchema,
} from "@tabula/contracts/http/invites";
import { expect, it, vi, afterEach } from "vitest";
import { z } from "zod";

import { AppModule } from "../src/app.module.js";
import { ACCESS_COOKIE } from "../src/modules/auth/session-cookies.js";
import { SessionLinks } from "../src/modules/auth/session-links.js";
import { BoardAccessNotifier } from "../src/modules/boards/access/board-access.notifier.js";
import { BoardAccessPolicy } from "../src/modules/boards/access/board-access.policy.js";
import { InviteAccess } from "../src/modules/invites/invite-access.js";
import { InvitesModule } from "../src/modules/invites/invites.module.js";
import { ShareLinksService } from "../src/modules/invites/share-links.service.js";
import { ShareSecret } from "../src/modules/invites/share-secret.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import {
  mockDatabase,
  setupBoardApp,
  boardId,
  appOrigin,
  sessionCookie,
  workspaceId,
  guestId,
} from "./board-app.js";

afterEach(() => {
  vi.unstubAllEnvs();
});
it("OpenAPI описывает все 17 операций с cookie и схемами ответов", async () => {
  vi.stubEnv("REDIS_URL", "");
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService)
    .useValue({})
    .compile();
  const app = module.createNestApplication({ logger: false });
  try {
    app.setGlobalPrefix("api");
    const { paths } = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .addCookieAuth(ACCESS_COOKIE, { type: "apiKey" }, ACCESS_COOKIE)
        .build(),
      {
        include: [InvitesModule],
        standardSchemaConverter: (schema, { schemaType }) => {
          if (schema instanceof z.ZodType)
            return {
              schema: z.toJSONSchema(schema, {
                target: "openapi-3.0",
                io: schemaType,
              }),
            };
        },
      },
    );
    expect(Object.values(paths).flatMap(Object.keys)).toHaveLength(17);
    for (const [path, item] of Object.entries(paths)) {
      for (const method of ["get", "post", "delete", "put"] as const) {
        const op = item[method];
        if (!op) continue;
        expect(op.summary).toBeTruthy();
        expect(op.security).toContainEqual({ [ACCESS_COOKIE]: [] });
        expect(op.parameters?.length ?? 0).toBe(path.includes("{") ? 1 : 0);
        for (const parameter of op.parameters ?? []) {
          expect(path).toContain(
            `{${"name" in parameter ? parameter.name : ""}}`,
          );
        }
        for (const status of ["400", "401", "403", "404", "503"])
          expect(op.responses[status]).toHaveProperty(
            "content.application/json.schema",
          );
        const empty = method === "delete" || path.endsWith("/resend");
        const json =
          method === "put" ||
          (method === "post" &&
            !path.endsWith("/resend") &&
            !path.endsWith("/regenerate"));
        expect(op.responses[empty ? "204" : "200"]).toBeDefined();
        expect(
          op.responses["200"] !== undefined && "content" in op.responses["200"],
        ).toBe(!empty);
        expect(!!op.requestBody && "content" in op.requestBody).toBe(json);
      }
    }
  } finally {
    await app.close();
  }
});

it("привязывает зашифрованный секрет к типу и id цели и требует отдельный ключ", () => {
  const key = randomBytes(32).toString("base64");
  const target = { target: "board", targetId: boardId } as const;
  const secret = new ShareSecret(
    new ConfigService({ SHARE_LINK_KEY: key, APP_URL: appOrigin }),
  );
  const row = {
    ...secret.issue(target),
    role: "viewer" as const,
    created_by: 1,
    created_at: new Date(),
    updated_at: new Date(),
    workspace_id: null,
    board_id: boardId,
  };
  const token = new URL(secret.response(row).url).pathname.slice(
    "/share/".length,
  );
  expect(() => secret.verify(row, token)).not.toThrow();
  expect(() =>
    secret.verify({ ...row, board_id: randomUUID() }, token),
  ).toThrow("Ссылка временно недоступна");
  expect(() =>
    secret.verify({ ...row, board_id: null, workspace_id: boardId }, token),
  ).toThrow("Ссылка временно недоступна");
  expect(() => secret.verify({ ...row, id: randomUUID() }, token)).toThrow(
    "Ссылка временно недоступна",
  );
  const shared = new ShareSecret(
    new ConfigService({ SHARE_LINK_KEY: key, MAIL_QUEUE_KEY: key }),
  );
  expect(() => shared.issue(target)).toThrow("Не задан отдельный ключ ссылок");
});

it("повторный DELETE отсутствующей ссылки перепроверяет подключения и сохраняет 404", async () => {
  const target = { target: "board", targetId: boardId } as const;
  const refresh = vi.fn<BoardAccessNotifier["refresh"]>();
  const tx = { shareLink: { findFirst: () => Promise.resolve(null) } };
  const module = await Test.createTestingModule({
    providers: [
      ShareLinksService,
      {
        provide: PrismaService,
        useValue: {
          $transaction: (run: (client: typeof tx) => Promise<unknown>) =>
            run(tx),
        },
      },
      {
        provide: InviteAccess,
        useValue: {
          resource: () => target,
          lockAuthor: vi.fn<InviteAccess["lockAuthor"]>(),
          require: vi.fn<InviteAccess["require"]>(),
        },
      },
      { provide: BoardAccessNotifier, useValue: { refresh } },
      { provide: SessionLinks, useValue: {} },
      { provide: BoardAccessPolicy, useValue: {} },
      { provide: ShareSecret, useValue: {} },
    ],
  }).compile();
  try {
    await expect(
      module.get(ShareLinksService).manage(1, target, "delete"),
    ).rejects.toMatchObject({ status: 404 });
    expect(refresh).toHaveBeenCalledWith("board", boardId);
  } finally {
    await module.close();
  }
});

it("разделяет сессии бывшего автора, учитывает членство и актуальную ссылку только своей доски", async () => {
  const database = mockDatabase();
  const linkId = randomUUID();
  const findUnique = vi
    .fn<() => Promise<{ role: string } | null>>()
    .mockResolvedValue({ role: "editor" });
  const withLinks = { ...database, shareLink: { findUnique } };
  const app = await setupBoardApp(withLinks);
  try {
    const policy = app.get(BoardAccessPolicy);
    vi.spyOn(app.get(SessionLinks), "get").mockImplementation((id) =>
      Promise.resolve(id === "5" ? linkId : null),
    );
    const board = {
      id: boardId,
      workspace_id: workspaceId,
      created_by: guestId,
    };
    expect(await policy.resolve(guestId, board, "5")).toEqual({
      role: "editor",
      permanentRole: null,
    });
    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: linkId, board_id: boardId } }),
    );
    expect((await policy.resolve(guestId, board, "6")).role).toBeNull();
    database.members.set(guestId, "viewer");
    expect((await policy.resolve(guestId, board, "6")).role).toBe("owner");
    const otherBoard = { ...board, created_by: 1 };
    expect(await policy.resolve(guestId, otherBoard, "5")).toEqual({
      role: "editor",
      permanentRole: "viewer",
    });
    findUnique.mockResolvedValue(null);
    expect((await policy.resolve(guestId, otherBoard, "5")).role).toBe(
      "viewer",
    );
  } finally {
    await app.close();
  }
});

it("отсекает выдачу owner, неверные адреса и превышение размера пачки", () => {
  const emails = ["a@example.test"];
  expect(CreateInvitesSchema.parse({ emails, role: "viewer" }).emails).toEqual(
    emails,
  );
  for (const bad of [[], ["a"], Array.from({ length: 21 }, () => emails[0])]) {
    expect(
      CreateInvitesSchema.safeParse({ emails: bad, role: "editor" }).success,
    ).toBe(false);
  }
  for (const schema of [CreateInvitesSchema, ShareLinkInputSchema]) {
    expect(schema.safeParse({ emails, role: "owner" }).success).toBe(false);
  }
});

it("требует сессию даже для preview, проверяет Origin и JSON до обращения к базе", async () => {
  const app = await setupBoardApp(mockDatabase());
  try {
    const token = randomBytes(32).toString("base64url");
    const post = (
      path: string,
      cookie: string,
      origin = appOrigin,
      type = "application/json",
    ) =>
      fetch(app.url + path, {
        method: "POST",
        headers: { cookie, origin, "content-type": type },
        body: JSON.stringify({ token }),
      });
    expect((await post("/invites/preview", "")).status).toBe(401);
    expect(
      (
        await post(
          "/invites/accept",
          sessionCookie,
          "https://other.example.test",
        )
      ).status,
    ).toBe(403);
    expect(
      (await post("/share-links/open", sessionCookie, appOrigin, "text/plain"))
        .status,
    ).toBe(415);
    expect(
      (await post(`/boards/${boardId}/invites`, sessionCookie)).status,
    ).toBe(400);
  } finally {
    await app.close();
  }
});
