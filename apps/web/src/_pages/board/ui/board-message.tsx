import { LockKeyhole, SearchX, Unplug } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { ApiRequestError } from "@/shared/api";
import { routes } from "@/shared/routes";
import { Button, buttonVariants } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";

export const BoardMessage = ({ children }: { children: ReactNode }) => (
  <div className="flex h-full w-full items-center justify-center p-4">
    {children}
  </div>
);

export const BoardLoadError = ({
  error,
  onRetry,
}: {
  error: Error;
  onRetry: () => void;
}) => {
  const status = error instanceof ApiRequestError ? error.status : 0;

  return (
    <BoardMessage>
      {status === 401 ? (
        <EmptyState
          icon={<LockKeyhole />}
          title="Войдите, чтобы открыть доску"
          description="Доска доступна только участникам."
          action={
            <Link className={buttonVariants()} href={routes.auth("login")}>
              Войти
            </Link>
          }
        />
      ) : status === 403 ? (
        <EmptyState
          icon={<LockKeyhole />}
          title="Нет доступа к доске"
          description="Попросите владельца пригласить вас."
        />
      ) : status === 404 ? (
        <EmptyState
          icon={<SearchX />}
          title="Доска не найдена"
          description="Её удалили или ссылка неверная."
        />
      ) : (
        <BoardConnectError title="Не удалось открыть доску" onRetry={onRetry} />
      )}
    </BoardMessage>
  );
};

export const BoardConnectError = ({
  title,
  onRetry,
}: {
  title: string;
  onRetry: () => void;
}) => (
  <EmptyState
    icon={<Unplug />}
    title={title}
    description="Проверьте связь и попробуйте ещё раз."
    action={<Button onClick={onRetry}>Повторить</Button>}
  />
);
