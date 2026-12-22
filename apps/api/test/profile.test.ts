import "reflect-metadata";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { Test } from "@nestjs/testing";
import {
  ProfileSchema,
  UpdateProfileSchema,
} from "@tabula/contracts/http/profile";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { AppModule } from "../src/app.module.js";
import { ACCESS_COOKIE } from "../src/modules/auth/session-cookies.js";
import { ProfileModule } from "../src/modules/profile/profile.module.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

const origin = "https://tabula.example.test";
const headers = {
  Cookie: `tabula_access=${"a".repeat(43)}`,
  Origin: origin,
  "Content-Type": "application/json",
};
const account = { id: 8, username: "Мария", email: "user@example.test" };
const settings = {
  avatar_key: "avatar",
  tg_chat_id: 123n,
  tg_status: false,
  tg_notifications: true,
};
type ProfileRow = Omit<typeof account, "username"> & {
  username: string | null;
  profile: typeof settings | null;
};
const user = {
  update: vi.fn<() => Promise<ProfileRow>>(),
};
const userProfile = {
  findUnique: vi.fn<() => Promise<typeof settings | null>>(),
};

async function setup() {
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService)
    .useValue({
      session: {
        findUnique: vi
          .fn<() => Promise<{ user: typeof account }>>()
          .mockResolvedValue({ user: account }),
      },
      user,
      userProfile,
    })
    .compile();
  const app = module.createNestApplication({ logger: false });
  app.setGlobalPrefix("api");
  await app.listen(0, "127.0.0.1");
  return app;
}

let app: Awaited<ReturnType<typeof setup>>;
let url: string;

beforeAll(async () => {
  vi.stubEnv("APP_URL", origin);
  app = await setup();
  url = `${await app.getUrl()}/api/users/profile`;
});
beforeEach(() => {
  userProfile.findUnique.mockReset().mockResolvedValue(settings);
  user.update.mockReset();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await app?.close();
});

it("группирует методы профиля в Swagger и описывает запрос и ответы", () => {
  const config = new DocumentBuilder()
    .addCookieAuth(ACCESS_COOKIE, { type: "apiKey" }, ACCESS_COOKIE)
    .build();
  const document = SwaggerModule.createDocument(app, config, {
    include: [ProfileModule],
  });
  const path = document.paths["/api/users/profile"];
  for (const operation of [path?.get, path?.patch]) {
    expect(operation?.tags).toEqual(["Профиль пользователя"]);
    expect(operation?.security).toContainEqual({ [ACCESS_COOKIE]: [] });
    expect(operation?.responses).toHaveProperty("401");
    expect(operation?.responses["200"]).toHaveProperty([
      "content",
      "application/json",
      "schema",
      "properties",
      "tgStatus",
    ]);
  }
  expect(path?.patch?.requestBody).toHaveProperty([
    "content",
    "application/json",
    "schema",
    "properties",
    "tgNotifications",
  ]);
  for (const status of ["400", "403", "415"]) {
    expect(path?.patch?.responses).toHaveProperty(status);
  }
});

function patch(body: object, overrides: Record<string, string> = {}) {
  return fetch(url, {
    method: "PATCH",
    headers: { ...headers, ...overrides },
    body: JSON.stringify(body),
  });
}

it("возвращает профиль текущего пользователя без идентификатора чата", async () => {
  const response = await fetch(url, { headers });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const result: unknown = await response.json();
  expect(result).toEqual({
    ...account,
    avatarKey: "avatar",
    tgStatus: false,
    tgNotifications: true,
  });
  expect(ProfileSchema.parse(result)).toEqual(result);
  expect(userProfile.findUnique).toHaveBeenCalledExactlyOnceWith({
    where: { user_id: account.id },
    select: { avatar_key: true, tg_status: true, tg_notifications: true },
  });
});

it("использует значения по умолчанию для пользователя без настроек", async () => {
  userProfile.findUnique.mockResolvedValueOnce(null);
  const response = await fetch(url, { headers });
  expect(await response.json()).toEqual({
    ...account,
    avatarKey: null,
    tgStatus: false,
    tgNotifications: false,
  });
});

it.each([
  { body: { username: "  Иван " }, name: "Иван", notifications: undefined },
  { body: { tgNotifications: false }, name: undefined, notifications: false },
  {
    body: { username: "Анна", tgNotifications: true },
    name: "Анна",
    notifications: true,
  },
])(
  "сохраняет только переданные поля $body",
  async ({ body, name, notifications }) => {
    user.update.mockResolvedValueOnce({
      ...account,
      username: name ?? account.username,
      profile: { ...settings, tg_notifications: notifications ?? true },
    });
    const response = await patch(body);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      ...account,
      username: name ?? account.username,
      avatarKey: "avatar",
      tgStatus: false,
      tgNotifications: notifications ?? true,
    });
    const data = { tg_notifications: notifications };
    expect(user.update).toHaveBeenCalledExactlyOnceWith({
      where: { id: account.id },
      data: {
        updated_at: expect.any(Date),
        ...(name !== undefined && { username: name }),
        ...(notifications !== undefined && {
          profile: { upsert: { create: data, update: data } },
        }),
      },
      select: expect.any(Object),
    });
  },
);

it.each([
  {},
  { username: " " },
  { username: "a".repeat(101) },
  { tgNotifications: "false" },
  { id: 5 },
  { username: "Иван", email: "other@example.test" },
  { avatarKey: "file" },
  { tgStatus: true },
  { tgChatId: "123" },
])("отклоняет недопустимое изменение %j", async (body) => {
  expect(UpdateProfileSchema.safeParse(body).success).toBe(false);
  expect((await patch(body)).status).toBe(400);
  expect(user.update).not.toHaveBeenCalled();
});

it("проверяет сессию, источник и тип запроса", async () => {
  const body = { tgNotifications: true };
  expect((await fetch(url)).status).toBe(401);
  expect(userProfile.findUnique).not.toHaveBeenCalled();
  expect((await patch(body, { Cookie: "" })).status).toBe(401);
  expect(
    (await patch(body, { Origin: "https://other.example.test" })).status,
  ).toBe(403);
  expect((await patch(body, { "Content-Type": "text/plain" })).status).toBe(
    415,
  );
  expect(user.update).not.toHaveBeenCalled();
});
