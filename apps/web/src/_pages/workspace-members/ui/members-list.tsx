"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import {
  authSessionQueryOptions,
  workspaceMembersQueryOptions,
} from "@/shared/api";
import { Button } from "@/shared/ui/button";
import { MemberRow } from "@/shared/ui/member-row";
import { PageHeader } from "@/shared/ui/page-header";
import { SearchInput } from "@/shared/ui/search-input";
import { Skeleton } from "@/shared/ui/skeleton";
import { TableHeader } from "@/shared/ui/table-header";

const roleLabels = {
  owner: "Владелец",
  editor: "Редактор",
  viewer: "Наблюдатель",
} as const;

function initial(name: string) {
  return Array.from(name.trimStart())[0]?.toLocaleUpperCase("ru") ?? "";
}

function MembersSkeleton() {
  return (
    <output
      aria-label="Загрузка участников"
      className="flex flex-col divide-y divide-(--color-divider)"
    >
      {Array.from({ length: 4 }, (_, index) => (
        <span
          key={index}
          className="flex h-[64px] items-center gap-(--space-16) px-(--space-16)"
        >
          <span className="flex min-w-0 flex-1 items-center gap-(--space-12)">
            <Skeleton className="size-[32px] shrink-0 rounded-full" />
            <span className="flex min-w-0 flex-1 flex-col gap-(--space-8)">
              <Skeleton className="h-[14px] w-full max-w-[160px]" />
              <Skeleton className="h-[12px] w-full max-w-[200px]" />
            </span>
          </span>
          <span className="hidden w-[200px] @min-[720px]:block">
            <Skeleton className="h-[14px] w-[96px]" />
          </span>
          <span className="hidden w-[32px] @min-[720px]:block" />
        </span>
      ))}
    </output>
  );
}

export function MembersList({ workspaceId }: { workspaceId: string }) {
  const session = useQuery({ ...authSessionQueryOptions(), enabled: false });
  const members = useQuery(workspaceMembersQueryOptions(workspaceId));
  const [search, setSearch] = useState("");

  const query = search.trim().toLocaleLowerCase("ru");
  const found = members.data?.filter(
    (member) =>
      query === "" ||
      [member.username ?? "", member.email].some((value) =>
        value.toLocaleLowerCase("ru").includes(query),
      ),
  );

  return (
    <>
      <PageHeader
        title="Участники"
        actions={
          <Button variant="accent" disabled>
            Пригласить
          </Button>
        }
      />
      {members.isError ? (
        <section className="flex flex-col items-start gap-4">
          <p role="alert" className="text-destructive text-sm">
            Не удалось загрузить участников
          </p>
          <Button
            variant="outline"
            loading={members.isFetching}
            onClick={() => void members.refetch()}
          >
            Попробовать снова
          </Button>
        </section>
      ) : (
        <>
          <div className="w-full min-w-0 sm:max-w-[320px]">
            <SearchInput
              placeholder="Поиск участников"
              clearLabel="Очистить поиск"
              value={search}
              onValueChange={setSearch}
              disabled={members.isPending}
            />
          </div>
          <section
            aria-label="Участники пространства"
            aria-busy={members.isPending}
            className="border-border bg-background @container flex w-full min-w-0 flex-col overflow-hidden rounded-[var(--radius-lg)] border"
          >
            <div className="hidden min-h-[40px] items-center border-b border-(--color-divider) @min-[720px]:flex">
              <TableHeader
                kind="members"
                labels={{ member: "Участник", role: "Роль" }}
              />
            </div>
            {found === undefined ? (
              <MembersSkeleton />
            ) : found.length === 0 ? (
              <p className="text-muted-foreground px-(--space-16) py-(--space-20) text-center [font:var(--type-body-s)]">
                Никого не нашли
              </p>
            ) : (
              <ul className="flex flex-col divide-y divide-(--color-divider)">
                {found.map((member) => {
                  const name = member.username ?? member.email;
                  return (
                    <li key={member.userId}>
                      <MemberRow
                        name={name}
                        email={member.email}
                        avatarFallback={initial(name)}
                        identityBadge={
                          member.userId === session.data?.userId ? (
                            <span className="text-foreground shrink-0 [font:var(--type-label)]">
                              (Вы)
                            </span>
                          ) : undefined
                        }
                        roleContent={roleLabels[member.role]}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </>
  );
}
