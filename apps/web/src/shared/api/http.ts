import type { QueryClient } from "@tanstack/react-query";

import {
  authSessionQueryOptions,
  readAuthSession,
  refreshSession,
} from "./auth";

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    message = "Не удалось выполнить запрос",
  ) {
    super(message);
  }
}

async function send(path: string, init: RequestInit) {
  const response = await fetch(`/api/${path}`, {
    cache: "no-store",
    ...init,
    credentials: "same-origin",
  });
  if (!response.ok) {
    throw new ApiRequestError(response.status);
  }
  return response;
}

export async function apiFetch(
  path: string,
  init: RequestInit = {},
  email?: string,
) {
  try {
    return await send(path, init);
  } catch (error) {
    if (!(error instanceof ApiRequestError) || error.status !== 401) {
      throw error;
    }
    try {
      await refreshSession();
      if (email !== undefined && (await readAuthSession()).email !== email) {
        throw error;
      }
    } catch {
      throw error;
    }
    return send(path, init);
  }
}

export async function sessionFetch(
  client: QueryClient,
  path: string,
  init?: RequestInit,
) {
  try {
    return await apiFetch(
      path,
      init,
      client.getQueryData(authSessionQueryOptions().queryKey)?.email,
    );
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 401) {
      void client.invalidateQueries(
        { queryKey: authSessionQueryOptions().queryKey, exact: true },
        { cancelRefetch: false },
      );
    }
    throw error;
  }
}

export function jsonBody(body: object): RequestInit {
  return {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}
