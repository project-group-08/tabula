import {
  AuthSessionSchema,
  VerifyEmailLinkSchema,
  type RequestEmailLink,
  type UpdateAuthProfile,
  type VerifyEmailLink,
} from "@tabula/contracts/http/auth";
import { queryOptions } from "@tanstack/react-query";

export class AuthRequestError extends Error {
  constructor(
    readonly status: number,
    message = "Не удалось выполнить запрос",
  ) {
    super(message);
  }
}

type ApiRequestOptions = {
  method?: "GET" | "POST" | "PATCH";
  body?: object;
  signal?: AbortSignal;
};

async function request(
  path: string,
  { method = "GET", body, signal }: ApiRequestOptions = {},
) {
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    signal,
    ...(body
      ? {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  if (!response.ok) {
    throw new AuthRequestError(response.status);
  }
  return response;
}

export async function requestEmailLink(body: RequestEmailLink) {
  await request("/api/auth/email-link", { method: "POST", body });
}

export async function verifyEmailLink(body: VerifyEmailLink) {
  if (!VerifyEmailLinkSchema.safeParse(body).success) {
    throw new AuthRequestError(400, "Некорректная ссылка");
  }
  return AuthSessionSchema.parse(
    await (
      await request("/api/auth/email-link/verify", { method: "POST", body })
    ).json(),
  );
}

let refreshInFlight: Promise<void> | undefined;

export async function refreshSession() {
  if (!refreshInFlight) {
    const refresh = async () => {
      // Другая вкладка могла обновить cookie, пока эта ждала блокировку.
      try {
        await request("/api/auth/session");
      } catch (error) {
        if (!(error instanceof AuthRequestError) || error.status !== 401)
          throw error;
        await request("/api/auth/refresh", { method: "POST" });
      }
    };
    refreshInFlight = (
      navigator.locks
        ? navigator.locks.request("tabula-auth-refresh", refresh)
        : refresh()
    ).finally(() => {
      refreshInFlight = undefined;
    });
  }
  await refreshInFlight;
}

export async function requestWithSession(
  path: string,
  options?: ApiRequestOptions,
) {
  try {
    return await request(path, options);
  } catch (error) {
    if (!(error instanceof AuthRequestError) || error.status !== 401)
      throw error;
    options?.signal?.throwIfAborted();
    await refreshSession();
    return request(path, options);
  }
}

export async function readAuthSession() {
  return AuthSessionSchema.parse(
    await (await requestWithSession("/api/auth/session")).json(),
  );
}

export function authSessionQueryOptions() {
  return queryOptions({
    queryKey: ["auth", "session"] as const,
    queryFn: readAuthSession,
    retry: false,
    staleTime: 0,
    refetchOnMount: "always",
    // Проверка доступа должна завершаться ошибкой сети, а не ждать reconnect.
    networkMode: "always",
  });
}

export async function updateAuthProfile(body: UpdateAuthProfile) {
  return AuthSessionSchema.parse(
    await (
      await requestWithSession("/api/auth/profile", { method: "PATCH", body })
    ).json(),
  );
}
