"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

import {
  AuthDialogFrame,
  AuthLink,
  consumeAuthReturnPath,
} from "@/features/auth";
import {
  AuthRequestError,
  authSessionQueryOptions,
  verifyEmailLink,
} from "@/shared/api";
import { routes } from "@/shared/routes";
import { Button } from "@/shared/ui/button";

export function AuthConfirmPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const token = useRef<string | null>(null);
  const { error, mutate } = useMutation({
    mutationFn: verifyEmailLink,
    onSuccess: async (profile) => {
      const { queryKey } = authSessionQueryOptions();
      // Старый запрос сессии не должен перезаписать результат нового входа.
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, profile);
      router.replace(consumeAuthReturnPath());
    },
  });

  useEffect(() => {
    if (token.current !== null) return;

    const { hash, pathname, search } = window.location;
    token.current = new URLSearchParams(hash.slice(1)).get("token") ?? "";
    window.history.replaceState(window.history.state, "", pathname + search);
    mutate({ token: token.current });
  }, [mutate]);

  const invalidLink =
    error instanceof AuthRequestError && [400, 401].includes(error.status);
  const title = invalidLink
    ? "Ссылка недействительна"
    : error
      ? "Не удалось подтвердить почту"
      : "Подтверждаем почту";

  return (
    <AuthDialogFrame
      open
      title={title}
      description={
        invalidLink ? "Запросите новую ссылку для входа." : undefined
      }
      onClose={() => router.replace(routes.auth("login"))}
    >
      {invalidLink && (
        <AuthLink mode="login" variant="accent">
          Вернуться ко входу
        </AuthLink>
      )}
      {error && !invalidLink && (
        <Button
          variant="accent"
          onClick={() => mutate({ token: token.current ?? "" })}
        >
          Попробовать снова
        </Button>
      )}
    </AuthDialogFrame>
  );
}
