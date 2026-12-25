import "reflect-metadata";
import { Test } from "@nestjs/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AppModule } from "../src/app.module.js";
import { AuthEmailQueue } from "../src/modules/auth/auth-email.queue.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

beforeEach(() => {
  vi.stubEnv("REDIS_URL", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

it("возвращает 400, если передали неверный email", async () => {
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService)
    .useValue({
      emailVerificationToken: {
        create: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
      },
    })
    .compile();
  const app = module.createNestApplication({ logger: false });

  try {
    app.setGlobalPrefix("api");
    await app.listen(0, "127.0.0.1");

    const response = await fetch(`${await app.getUrl()}/api/auth/email-link`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "test" }),
    });

    expect(response.status).toBe(400);
  } finally {
    await app.close();
  }
});

it("записывает и отправляет ссылку на один нормализованный email", async () => {
  vi.stubEnv("APP_URL", "http://localhost:3000");

  const create = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const enqueue = vi
    .fn<AuthEmailQueue["enqueue"]>()
    .mockResolvedValue(undefined);
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService)
    .useValue({
      emailVerificationToken: {
        create,
      },
    })
    .overrideProvider(AuthEmailQueue)
    .useValue({ enqueue })
    .compile();
  const app = module.createNestApplication({ logger: false });

  try {
    app.setGlobalPrefix("api");
    await app.listen(0, "127.0.0.1");

    const response = await fetch(`${await app.getUrl()}/api/auth/email-link`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "Test@Example.test" }),
    });

    expect(response.status).toBe(204);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ email: "test@example.test" }),
      }),
    );
    expect(enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "test@example.test",
        token: expect.any(String),
      }),
    );
  } finally {
    await app.close();
  }
});

it("отправляет только одну ссылку при двух быстрых запросах", async () => {
  vi.stubEnv("APP_URL", "http://localhost:3000");

  const create = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const enqueue = vi
    .fn<AuthEmailQueue["enqueue"]>()
    .mockResolvedValue(undefined);

  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService)
    .useValue({ emailVerificationToken: { create } })
    .overrideProvider(AuthEmailQueue)
    .useValue({ enqueue })
    .compile();

  const app = module.createNestApplication({ logger: false });

  try {
    app.setGlobalPrefix("api");
    await app.listen(0, "127.0.0.1");

    const url = `${await app.getUrl()}/api/auth/email-link`;
    const request = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "test@example.test" }),
    };

    const first = await fetch(url, request);
    const second = await fetch(url, request);

    expect(first.status).toBe(204);
    expect(second.status).toBe(429);
    expect(create).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledTimes(1);
  } finally {
    await app.close();
  }
});

it("отправляет больше запросов с одного ip, чем допустимо", async () => {
  vi.stubEnv("APP_URL", "http://localhost:3000");

  const create = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const enqueue = vi
    .fn<AuthEmailQueue["enqueue"]>()
    .mockResolvedValue(undefined);

  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService)
    .useValue({ emailVerificationToken: { create } })
    .overrideProvider(AuthEmailQueue)
    .useValue({ enqueue })
    .compile();

  const app = module.createNestApplication({ logger: false });

  try {
    app.setGlobalPrefix("api");
    await app.listen(0, "127.0.0.1");

    const url = `${await app.getUrl()}/api/auth/email-link`;
    const statuses: number[] = [];

    for (let i = 1; i <= 6; i += 1) {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: `test${i}@example.test` }),
      });

      statuses.push(response.status);
    }

    expect(statuses).toEqual([204, 204, 204, 204, 204, 429]);
    expect(create).toHaveBeenCalledTimes(5);
    expect(enqueue).toHaveBeenCalledTimes(5);
  } finally {
    await app.close();
  }
});

it("возвращает 400, если токен имеет неверный формат", async () => {
  vi.stubEnv("APP_URL", "http://localhost:3000");
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService)
    .useValue({
      emailVerificationToken: {
        create: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
      },
    })
    .compile();
  const app = module.createNestApplication({ logger: false });

  try {
    app.setGlobalPrefix("api");
    await app.listen(0, "127.0.0.1");

    const response = await fetch(
      `${await app.getUrl()}/api/auth/email-link/verify`,
      {
        method: "POST",
        headers: {
          Origin: "http://localhost:3000",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ token: "short" }),
      },
    );

    expect(response.status).toBe(400);
  } finally {
    await app.close();
  }
});

it("возвращает 503 при сбое очереди, отзывает ссылку и принимает повтор", async () => {
  const create = vi
    .fn<(input: { data: { token_hash: Uint8Array } }) => Promise<void>>()
    .mockResolvedValue(undefined);
  const updateMany = vi
    .fn<() => Promise<{ count: number }>>()
    .mockResolvedValue({ count: 1 });
  const enqueue = vi
    .fn<AuthEmailQueue["enqueue"]>()
    .mockRejectedValueOnce(new Error("Redis"))
    .mockResolvedValue(undefined);
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService)
    .useValue({ emailVerificationToken: { create, updateMany } })
    .overrideProvider(AuthEmailQueue)
    .useValue({ enqueue })
    .compile();
  const app = module.createNestApplication({ logger: false });
  try {
    app.setGlobalPrefix("api");
    await app.listen(0, "127.0.0.1");
    const path = `${await app.getUrl()}/api/auth/email-link`;
    const request = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "retry@example.test" }),
    };
    expect((await fetch(path, request)).status).toBe(503);
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        token_hash: create.mock.calls[0]?.[0].data.token_hash,
        used_at: null,
      },
      data: { revoked_at: expect.any(Date) },
    });
    expect((await fetch(path, request)).status).toBe(204);
  } finally {
    await app.close();
  }
});
