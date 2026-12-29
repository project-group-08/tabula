import "reflect-metadata";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { OpenAPIObject } from "@nestjs/swagger";
import { Test } from "@nestjs/testing";
import { HttpErrorResponseSchema } from "@tabula/contracts/http/errors";
import { afterEach, expect, it, vi } from "vitest";

import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/configure-app.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

const operations = [
  ["/api/health", "get", "204"],
  ["/api/invites/{inviteId}/resend", "post", "204"],
  ["/api/invites/{inviteId}", "delete", "204"],
  ["/api/invites/preview", "post", "200"],
  ["/api/invites/accept", "post", "200"],
  ["/api/share-links/open", "post", "200"],
  ["/api/workspaces/{workspaceId}/invites", "get", "200"],
  ["/api/workspaces/{workspaceId}/invites", "post", "200"],
  ["/api/workspaces/{workspaceId}/share-link", "get", "200"],
  ["/api/workspaces/{workspaceId}/share-link", "put", "200"],
  ["/api/workspaces/{workspaceId}/share-link", "delete", "204"],
  ["/api/workspaces/{workspaceId}/share-link/regenerate", "post", "200"],
  ["/api/boards/{boardId}/invites", "get", "200"],
  ["/api/boards/{boardId}/invites", "post", "200"],
  ["/api/boards/{boardId}/share-link", "get", "200"],
  ["/api/boards/{boardId}/share-link", "put", "200"],
  ["/api/boards/{boardId}/share-link", "delete", "204"],
  ["/api/boards/{boardId}/share-link/regenerate", "post", "200"],
  ["/api/auth/email-link", "post", "204"],
  ["/api/auth/email-link/verify", "post", "200"],
  ["/api/auth/refresh", "post", "204"],
  ["/api/auth/logout", "post", "204"],
  ["/api/auth/session", "get", "200"],
  ["/api/auth/profile", "patch", "200"],
  ["/api/users/profile/avatar", "put", "200"],
  ["/api/users/profile/avatar", "delete", "204"],
  ["/api/users/{id}/avatar", "get", "200", "image/webp"],
  ["/api/workspaces", "get", "200"],
  ["/api/workspaces", "post", "201"],
  ["/api/workspaces/{workspaceId}", "patch", "200"],
  ["/api/workspaces/{workspaceId}", "delete", "204"],
  ["/api/workspaces/{workspaceId}/logo", "put", "200"],
  ["/api/workspaces/{workspaceId}/logo", "delete", "204"],
  ["/api/workspaces/{workspaceId}/logo/{logoId}", "get", "200", "image/png"],
  ["/api/workspaces/{workspaceId}/members", "get", "200"],
  ["/api/workspaces/{workspaceId}/boards", "get", "200"],
  ["/api/workspaces/{workspaceId}/boards", "post", "201"],
  ["/api/workspaces/{workspaceId}/boards/trash", "get", "200"],
  ["/api/workspaces/{workspaceId}/boards/{boardId}", "delete", "204"],
  ["/api/users/profile", "get", "200"],
  ["/api/users/profile", "patch", "200"],
  ["/api/boards/{boardId}", "get", "200"],
  ["/api/boards/{boardId}", "patch", "200"],
  ["/api/boards/{boardId}", "delete", "204"],
  ["/api/boards/{boardId}/copy", "post", "201"],
  ["/api/boards/{boardId}/restore", "post", "200"],
  ["/api/boards/{boardId}/permanent", "delete", "204"],
  ["/api/boards/{boardId}/files", "post", "201"],
  ["/api/boards/{boardId}/files/{fileId}", "get", "200", "audio/webm"],
  ["/api/boards/{boardId}/versions", "get", "200"],
  [
    "/api/boards/{boardId}/versions/{versionId}/snapshot",
    "get",
    "200",
    "application/octet-stream",
  ],
  ["/api/boards/{boardId}/versions/{versionId}/restore", "post", "204"],
  ["/api/boards/{boardId}/comments", "get", "200"],
  ["/api/boards/{boardId}/comments", "post", "201"],
  ["/api/boards/{boardId}/comments/{threadId}", "patch", "200"],
  ["/api/boards/{boardId}/comments/{threadId}", "delete", "204"],
  ["/api/boards/{boardId}/comments/{threadId}/messages", "post", "201"],
  [
    "/api/boards/{boardId}/comments/{threadId}/messages/{messageId}",
    "patch",
    "200",
  ],
  [
    "/api/boards/{boardId}/comments/{threadId}/messages/{messageId}",
    "delete",
    "200",
  ],
] as const;

let app: NestExpressApplication | undefined;

afterEach(async () => {
  vi.unstubAllEnvs();
  await app?.close();
  app = undefined;
});

it.each(["development", "production"])(
  "публикует Swagger UI и OpenAPI в режиме %s",
  async (env) => {
    vi.stubEnv("NODE_ENV", env);
    vi.stubEnv("REDIS_URL", "");
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();
    app = module.createNestApplication<NestExpressApplication>({
      logger: false,
    });
    configureApp(app);
    await app.listen(0, "127.0.0.1");

    const url = await app.getUrl();
    const health = await fetch(`${url}/api/health`);
    expect(health.status).toBe(204);
    expect(await health.text()).toBe("");

    const ui = await fetch(`${url}/api/docs`);
    expect(ui.status).toBe(200);
    expect(await ui.text()).toContain("swagger-ui-bundle.js");
    const script = await fetch(`${url}/api/docs/swagger-ui-bundle.js`);
    expect(script.ok).toBe(true);
    await script.arrayBuffer();

    const spec = await fetch(`${url}/api/openapi.json`);
    expect(spec.status).toBe(200);
    const { paths, components } = (await spec.json()) as OpenAPIObject;
    expect(Object.values(paths).flatMap(Object.keys)).toHaveLength(
      operations.length,
    );

    const withoutBody = expect.not.objectContaining({
      content: expect.anything(),
    });
    const jsonSchema = expect.anything();
    const withSchema = (binaryType?: string) =>
      expect.objectContaining({
        content: expect.objectContaining({
          [binaryType ?? "application/json"]: expect.objectContaining({
            schema: binaryType
              ? { type: "string", format: "binary" }
              : jsonSchema,
          }),
        }),
      });
    for (const [path, method, status, binaryType] of operations) {
      const operation = paths[path]?.[method];
      expect(operation?.summary).toBeTruthy();
      expect(operation?.tags?.length).toBeTruthy();
      const params = (operation?.parameters ?? []).flatMap((p) =>
        "in" in p && p.in === "path" ? [p.name] : [],
      );
      const names = Array.from(
        path.matchAll(/\{(\w+)\}/g),
        (match) => match[1],
      );
      expect(params).toHaveLength(names.length);
      expect(params).toEqual(expect.arrayContaining(names));
      const response = operation?.responses[status];
      expect(response).toBeDefined();
      expect(response).toEqual(
        status === "204" ? withoutBody : withSchema(binaryType),
      );
      const errorResponses = Object.entries(operation?.responses ?? {}).filter(
        ([code]) => /^[45]\d{2}$/.test(code),
      );
      for (const [, errorResponse] of errorResponses) {
        expect(errorResponse).toEqual(withSchema());
      }
    }

    const protectedOperations = operations.filter(
      ([path]) => !path.startsWith("/api/auth/") && path !== "/api/health",
    );
    for (const [path, method] of protectedOperations) {
      expect(paths[path]?.[method]?.security).toContainEqual({
        tabula_access: [],
      });
    }
    for (const upload of [
      paths["/api/workspaces/{workspaceId}/logo"]?.put,
      paths["/api/boards/{boardId}/files"]?.post,
    ]) {
      expect(upload?.requestBody).toHaveProperty(
        [
          "content",
          "multipart/form-data",
          "schema",
          "properties",
          "file",
          "format",
        ],
        "binary",
      );
    }
    expect(
      paths["/api/workspaces/{workspaceId}/boards"]?.get?.responses["200"],
    ).toHaveProperty(
      ["content", "application/json", "schema", "properties", "items", "type"],
      "array",
    );
    for (const operation of [
      paths["/api/auth/email-link/verify"]?.post,
      paths["/api/auth/refresh"]?.post,
      paths["/api/auth/logout"]?.post,
      paths["/api/auth/profile"]?.patch,
    ]) {
      expect(operation?.description).toContain("APP_URL");
      expect(operation?.parameters).not.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: "Origin", in: "header" }),
        ]),
      );
    }

    const unauthenticated = await fetch(`${url}/api/auth/session`);
    expect(unauthenticated.status).toBe(401);
    expect(
      HttpErrorResponseSchema.parse(await unauthenticated.json()),
    ).toMatchObject({
      statusCode: 401,
      message: expect.any(String),
    });
    const invalidEmail = await fetch(`${url}/api/auth/email-link`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    expect(invalidEmail.status).toBe(400);
    expect(
      HttpErrorResponseSchema.parse(await invalidEmail.json()),
    ).toMatchObject({
      statusCode: 400,
      message: [expect.any(String)],
    });

    expect(paths["/api/health"]?.get?.security).toBeUndefined();
    expect(components?.securitySchemes).toMatchObject({
      tabula_access: { type: "apiKey", in: "cookie", name: "tabula_access" },
      tabula_refresh: { type: "apiKey", in: "cookie", name: "tabula_refresh" },
    });
    expect(paths["/api/auth/refresh"]?.post).toMatchObject({
      security: [{ tabula_refresh: [] }],
      responses: { "204": { headers: { "Set-Cookie": {} } } },
    });
    expect(paths["/api/workspaces"]?.post).toMatchObject({
      security: [{ tabula_access: [] }],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              required: ["name"],
              properties: {
                name: { type: "string", minLength: 1, maxLength: 255 },
              },
            },
          },
        },
      },
      responses: {
        "201": {
          content: {
            "application/json": {
              schema: {
                properties: {
                  id: { type: "string", format: "uuid" },
                  created_at: { type: "string", format: "date-time" },
                },
              },
            },
          },
        },
      },
    });
    expect(
      paths["/api/workspaces/{workspaceId}/boards/{boardId}"]?.delete
        ?.parameters,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "workspaceId",
          in: "path",
          required: true,
          schema: { type: "string", format: "uuid" },
        }),
        expect.objectContaining({
          name: "boardId",
          in: "path",
          required: true,
          schema: { type: "string", format: "uuid" },
        }),
      ]),
    );
  },
);
