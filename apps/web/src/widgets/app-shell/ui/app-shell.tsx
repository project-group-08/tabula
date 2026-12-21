"use client";

import type { AuthSession } from "@tabula/contracts/http/auth";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

import {
  authSessionQueryOptions,
  createWorkspace,
  workspacesQueryOptions,
} from "@/shared/api";
import {
  routes,
  workspaceSections,
  type WorkspaceSection,
} from "@/shared/routes";
import { Button } from "@/shared/ui/button";
import { Skeleton } from "@/shared/ui/skeleton";

import { CreateWorkspaceDialog } from "./create-workspace-dialog";
import { WorkspaceSidebar } from "./workspace-sidebar";

const memberPlural = new Intl.PluralRules("ru");
const memberForms = { one: "участник", few: "участника" } as const;

function memberLabel(count: number) {
  const form = memberPlural.select(count);
  const label =
    form === "one" || form === "few" ? memberForms[form] : "участников";
  return `${count} ${label}`;
}

function initial(name: string) {
  return Array.from(name.trimStart())[0]?.toLocaleUpperCase("ru") ?? "";
}

type AppShellProps = {
  workspaceId?: string;
  section: WorkspaceSection;
  children: ReactNode;
};

export function AppShellScreen({
  profile,
  options,
  create,
  workspaceId,
  section,
  children,
}: AppShellProps & {
  profile: AuthSession;
  options: ReturnType<typeof workspacesQueryOptions>;
  create: typeof createWorkspace;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const list = useQuery(options);
  const [createOpen, setCreateOpen] = useState(false);

  const name = profile.username ?? profile.email;
  const items = (list.data ?? []).map(({ id, name, memberCount, logoUrl }) => ({
    id,
    name,
    meta: memberLabel(memberCount),
    markFallback: initial(name),
    markSrc: logoUrl ?? undefined,
  }));
  const currentId =
    workspaceId ??
    (list.data?.find(({ personal }) => personal) ?? list.data?.[0])?.id;
  const workspace = items.find((item) => item.id === currentId);
  const links = workspace
    ? Object.fromEntries(
        workspaceSections.map((item) => [
          item,
          routes.workspace(workspace.id, item),
        ]),
      )
    : {};
  const sidebarStatus = list.isPending ? (
    <output
      aria-label="Загрузка пространств"
      className="flex h-[48px] w-full items-center gap-(--space-8) p-(--space-8)"
    >
      <Skeleton className="size-[32px] shrink-0 rounded-[var(--radius-sm)]" />
      <span className="flex min-w-0 flex-1 flex-col gap-(--space-4)">
        <Skeleton className="h-[14px] w-3/4" />
        <Skeleton className="h-[12px] w-1/2" />
      </span>
    </output>
  ) : list.isError ? (
    <div className="flex flex-col gap-2">
      <p role="alert" className="text-destructive text-sm">
        Не удалось загрузить пространства
      </p>
      <Button
        variant="outline"
        loading={list.isFetching}
        onClick={() => void list.refetch()}
      >
        Попробовать снова
      </Button>
    </div>
  ) : !workspace && items.length > 0 ? (
    <div className="flex flex-col gap-2">
      <p className="text-muted-foreground text-sm">Пространство недоступно</p>
      <Button variant="outline" onClick={() => router.push(routes.workspaces)}>
        Мои пространства
      </Button>
    </div>
  ) : undefined;

  return (
    <div className="flex min-h-dvh min-w-0 flex-col md:flex-row">
      <WorkspaceSidebar
        className="min-h-0 w-full border-r-0 border-b md:min-h-dvh md:w-64 md:border-r md:border-b-0"
        workspace={workspace}
        workspaces={items}
        onSelectWorkspace={(id) => router.push(routes.workspace(id, section))}
        onCreateWorkspace={() => setCreateOpen(true)}
        links={links}
        currentSection={section}
        status={sidebarStatus}
        profile={{ name, email: profile.email, avatarFallback: initial(name) }}
      />
      <main className="mx-auto flex w-full max-w-[1184px] min-w-0 flex-1 flex-col gap-6 p-4 sm:p-8">
        {children}
      </main>
      {createOpen && (
        <CreateWorkspaceDialog
          create={create}
          onClose={() => setCreateOpen(false)}
          onCreated={(created) => {
            queryClient.setQueryData(options.queryKey, (workspaces = []) => {
              if (workspaces.some(({ id }) => id === created.id))
                return workspaces;
              // При создании API добавляет одного участника: владельца.
              return [
                ...workspaces,
                { ...created, memberCount: 1, personal: false },
              ];
            });
            setCreateOpen(false);
            void queryClient.invalidateQueries({
              queryKey: options.queryKey,
              exact: true,
            });
            router.push(routes.workspace(created.id));
          }}
        />
      )}
    </div>
  );
}

export function AppShell(props: AppShellProps) {
  const session = useQuery({ ...authSessionQueryOptions(), enabled: false });
  return session.data ? (
    <AppShellScreen
      key={session.data.email}
      profile={session.data}
      options={workspacesQueryOptions(session.data.email)}
      create={createWorkspace}
      {...props}
    />
  ) : null;
}
