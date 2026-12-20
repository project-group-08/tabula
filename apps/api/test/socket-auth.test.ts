import { Logger, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { afterEach, expect, it, vi } from "vitest";

import type { SessionService } from "../src/modules/auth/session.service.js";
import { SocketAuthenticator } from "../src/modules/auth/socket-auth.js";

const appOrigin = "https://tabula.example.test";

function authenticator(
  env: Record<string, string>,
  sessions: Partial<SessionService>,
) {
  return new SocketAuthenticator(
    new ConfigService(env),
    sessions as SessionService,
  );
}

afterEach(() => {
  vi.useRealTimers();
});

it("при пустом SOCKET_SESSION_CHECK_MS проверяет сессию раз в 30 секунд", async () => {
  vi.useFakeTimers();
  const activeUntil = vi
    .fn<SessionService["activeUntil"]>()
    .mockResolvedValue(new Date(Date.now() + 60 * 60 * 1000));
  const auth = authenticator({ SOCKET_SESSION_CHECK_MS: "" }, { activeUntil });

  auth.watch(
    {
      data: { sessionId: "1" },
      once: () => undefined,
      disconnect: () => undefined,
    },
    () => undefined,
  );

  await vi.advanceTimersByTimeAsync(29_999);
  expect(activeUntil).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(activeUntil).toHaveBeenCalledTimes(1);
});

it("отключает сокет после срока сессии, если проверить её не удаётся", async () => {
  vi.useFakeTimers();
  vi.spyOn(Logger.prototype, "warn").mockReturnValue(undefined);
  const activeUntil = vi
    .fn<SessionService["activeUntil"]>()
    .mockRejectedValue(new Error("connection refused"));
  const auth = authenticator(
    { SOCKET_SESSION_CHECK_MS: "1000" },
    { activeUntil },
  );
  const expired = vi.fn<() => void>();
  const disconnect = vi.fn<(close: boolean) => void>();

  auth.watch(
    {
      data: { sessionId: "1", sessionExpiresAt: Date.now() + 2_500 },
      once: () => undefined,
      disconnect,
    },
    expired,
  );

  await vi.advanceTimersByTimeAsync(2_000);
  expect(disconnect).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(expired).toHaveBeenCalledOnce();
  expect(disconnect).toHaveBeenCalledWith(true);
});

it("отключает сокет после срока сессии, пока проверка сессии висит", async () => {
  vi.useFakeTimers();
  vi.spyOn(Logger.prototype, "warn").mockReturnValue(undefined);
  const activeUntil = vi
    .fn<SessionService["activeUntil"]>()
    .mockReturnValue(new Promise(() => undefined));
  const auth = authenticator(
    { SOCKET_SESSION_CHECK_MS: "1000" },
    { activeUntil },
  );
  const expired = vi.fn<() => void>();
  const disconnect = vi.fn<(close: boolean) => void>();

  auth.watch(
    {
      data: { sessionId: "1", sessionExpiresAt: Date.now() + 2_500 },
      once: () => undefined,
      disconnect,
    },
    expired,
  );

  await vi.advanceTimersByTimeAsync(2_000);
  expect(disconnect).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(2_000);
  expect(expired).toHaveBeenCalledOnce();
  expect(disconnect).toHaveBeenCalledWith(true);
});

it("не ждёт зависшую проверку сессии и замечает отзыв следующей", async () => {
  vi.useFakeTimers();
  vi.spyOn(Logger.prototype, "warn").mockReturnValue(undefined);
  const activeUntil = vi
    .fn<SessionService["activeUntil"]>()
    .mockReturnValueOnce(new Promise(() => undefined))
    .mockResolvedValue(null);
  const auth = authenticator(
    { SOCKET_SESSION_CHECK_MS: "1000" },
    { activeUntil },
  );
  const expired = vi.fn<() => void>();
  const disconnect = vi.fn<(close: boolean) => void>();

  auth.watch(
    {
      data: { sessionId: "1", sessionExpiresAt: Date.now() + 60 * 60 * 1000 },
      once: () => undefined,
      disconnect,
    },
    expired,
  );

  await vi.advanceTimersByTimeAsync(3_000);
  expect(activeUntil).toHaveBeenCalledTimes(2);
  expect(expired).toHaveBeenCalledOnce();
  expect(disconnect).toHaveBeenCalledWith(true);
});

it("пишет в лог сбой проверки подключения, но не отказ в доступе", async () => {
  const warn = vi.spyOn(Logger.prototype, "warn").mockReturnValue(undefined);
  const requireSession = vi.fn<SessionService["requireSession"]>();
  const auth = authenticator({ APP_URL: appOrigin }, { requireSession });
  const connect = () =>
    new Promise<Error | undefined>((resolve) => {
      auth.middleware()(
        { handshake: { headers: { origin: appOrigin } }, data: {} },
        resolve,
      );
    });

  requireSession.mockRejectedValueOnce(new UnauthorizedException());
  expect(await connect()).toEqual(new Error("Нет доступа"));
  expect(warn).not.toHaveBeenCalled();

  requireSession.mockRejectedValueOnce(new Error("connection refused"));
  expect(await connect()).toEqual(new Error("Нет доступа"));
  expect(warn).toHaveBeenCalledWith(
    "Не удалось проверить подключение: Error: connection refused",
  );
});
