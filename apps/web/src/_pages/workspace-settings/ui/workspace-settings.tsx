"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  EditWorkspaceSchema,
  UploadWorkspaceLogoMetaSchema,
  WorkspaceLogoMimeSchema,
  type EditWorkspace,
} from "@tabula/contracts/http/workspaces";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { useForm } from "react-hook-form";

import {
  ApiRequestError,
  authSessionQueryOptions,
  deleteWorkspace,
  deleteWorkspaceLogo,
  renameWorkspace,
  uploadWorkspaceLogo,
  workspaceKeys,
  workspaceMembersQueryOptions,
  workspacesQueryOptions,
} from "@/shared/api";
import { routes } from "@/shared/routes";
import { Button } from "@/shared/ui/button";
import { Dialog, DialogContent } from "@/shared/ui/dialog";
import { Field } from "@/shared/ui/field";
import { Input } from "@/shared/ui/input";
import { PageHeader } from "@/shared/ui/page-header";
import { Skeleton } from "@/shared/ui/skeleton";
import { useToast } from "@/shared/ui/toast";
import { WorkspaceMark } from "@/shared/ui/workspace-mark";

function SettingsSection({
  id,
  title,
  description,
  centered = false,
  children,
}: {
  id: string;
  title: string;
  description: string;
  centered?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className={`border-border bg-background flex w-full min-w-0 flex-col gap-(--space-16) rounded-[var(--radius-lg)] border p-(--space-24) md:flex-row md:gap-(--space-32) ${centered ? "md:items-center" : ""}`}
    >
      <div className="flex min-w-0 flex-col gap-(--space-4) md:w-[320px] md:shrink-0">
        <h2 id={id} className="text-foreground [font:var(--type-label)]">
          {title}
        </h2>
        <p className="text-muted-foreground [font:var(--type-body-s)]">
          {description}
        </p>
      </div>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-(--space-16)">
        {children}
      </div>
    </section>
  );
}

function SettingsSkeleton() {
  return (
    <output
      aria-label="Загрузка настроек"
      className="border-border bg-background flex w-full min-w-0 flex-col gap-(--space-16) rounded-[var(--radius-lg)] border p-(--space-24) md:flex-row md:gap-(--space-32)"
    >
      <span className="flex min-w-0 flex-col gap-(--space-8) md:w-[320px] md:shrink-0">
        <Skeleton className="h-[14px] w-[96px]" />
        <Skeleton className="h-[14px] w-full max-w-[280px]" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-(--space-16)">
        <span className="flex items-center gap-(--space-16)">
          <Skeleton className="size-[64px] shrink-0 rounded-[var(--radius-md)]" />
          <span className="flex min-w-0 flex-1 flex-col gap-(--space-8)">
            <Skeleton className="h-[14px] w-[160px]" />
            <Skeleton className="h-[12px] w-full max-w-[320px]" />
          </span>
        </span>
        <Skeleton className="h-[14px] w-[160px]" />
        <Skeleton className="h-[36px] w-full max-w-[400px] rounded-[var(--radius-md)]" />
        <Skeleton className="h-[36px] w-[104px] rounded-[var(--radius-md)]" />
      </span>
    </output>
  );
}

function logoProblem(error: Error) {
  if (error instanceof ApiRequestError) {
    if (error.status === 413) return "Файл больше 2 МБ";
    if (error.status === 415) return "Подойдёт только PNG или JPG";
    if (error.status === 403)
      return "Менять логотип может только владелец пространства";
  }
  return "Не удалось обновить логотип. Попробуйте ещё раз.";
}

function WorkspaceLogo({
  workspaceId,
  name,
  logoUrl,
  editable,
}: {
  workspaceId: string;
  name: string;
  logoUrl?: string | null;
  editable: boolean;
}) {
  const toast = useToast();
  const picker = useRef<HTMLInputElement>(null);
  const [invalid, setInvalid] = useState<string>();
  const upload = useMutation({
    mutationFn: (file: File, { client }) =>
      uploadWorkspaceLogo(client, workspaceId, file),
    onSuccess: (_, __, ___, { client }) => {
      void client.invalidateQueries({ queryKey: workspaceKeys.list() });
      toast.add({ variant: "success", title: "Логотип обновлён" });
    },
  });
  const remove = useMutation({
    mutationFn: (_: void, { client }) =>
      deleteWorkspaceLogo(client, workspaceId),
    onSuccess: (_, __, ___, { client }) => {
      void client.invalidateQueries({ queryKey: workspaceKeys.list() });
      toast.add({ variant: "success", title: "Логотип удалён" });
    },
  });
  const problem =
    invalid ??
    (upload.error
      ? logoProblem(upload.error)
      : remove.error
        ? "Не удалось удалить логотип. Попробуйте ещё раз."
        : undefined);

  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    upload.reset();
    remove.reset();
    if (!WorkspaceLogoMimeSchema.safeParse(file.type).success) {
      setInvalid("Подойдёт только PNG или JPG");
      return;
    }
    if (
      !UploadWorkspaceLogoMetaSchema.safeParse({
        mime: file.type,
        size: file.size,
      }).success
    ) {
      setInvalid("Файл больше 2 МБ");
      return;
    }
    setInvalid(undefined);
    upload.mutate(file);
  };

  return (
    <div className="flex min-w-0 items-center gap-(--space-16)">
      <WorkspaceMark
        name={name}
        fallback={
          Array.from(name.trimStart())[0]?.toLocaleUpperCase("ru") ?? ""
        }
        src={logoUrl ?? undefined}
        size="large"
      />
      <div className="flex min-w-0 flex-col items-start gap-(--space-8)">
        <p className="text-foreground [font:var(--type-label)]">
          Логотип пространства
        </p>
        {editable && (
          <div className="flex flex-wrap gap-(--space-8)">
            <Button
              variant="outline"
              loading={upload.isPending}
              disabled={remove.isPending}
              onClick={() => picker.current?.click()}
            >
              Загрузить
            </Button>
            <Button
              variant="ghost"
              loading={remove.isPending}
              disabled={!logoUrl || upload.isPending}
              onClick={() => {
                setInvalid(undefined);
                upload.reset();
                remove.mutate();
              }}
            >
              Удалить
            </Button>
            <input
              ref={picker}
              type="file"
              accept="image/png,image/jpeg"
              aria-label="Файл логотипа"
              hidden
              onChange={choose}
            />
          </div>
        )}
        {editable && (
          <p className="text-muted-foreground [font:var(--type-caption)]">
            PNG или JPG, лучше квадратный
          </p>
        )}
        {problem && (
          <p
            role="alert"
            className="text-destructive [font:var(--type-caption)]"
          >
            {problem}
          </p>
        )}
      </div>
    </div>
  );
}

function RenameWorkspaceForm({
  workspaceId,
  name,
  editable,
}: {
  workspaceId: string;
  name: string;
  editable: boolean;
}) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<EditWorkspace>({
    resolver: zodResolver(EditWorkspaceSchema),
    defaultValues: { name },
  });
  const save = useMutation({
    mutationFn: (body: EditWorkspace, { client }) =>
      renameWorkspace(client, workspaceId, body),
    onSuccess: (_, __, ___, { client }) => {
      void client.invalidateQueries({ queryKey: workspaceKeys.list() });
      toast.add({ variant: "success", title: "Название сохранено" });
    },
  });

  return (
    <form
      aria-label="Название пространства"
      className="flex w-full max-w-[400px] flex-col items-start gap-(--space-16)"
      noValidate
      onSubmit={(event) =>
        void handleSubmit((body) => save.mutate(body))(event)
      }
    >
      <Field
        label="Название пространства"
        error={errors.name && "Введите название до 255 символов"}
      >
        {(control) => (
          <Input
            {...control}
            {...register("name")}
            readOnly={!editable || save.isPending}
          />
        )}
      </Field>
      {save.isError && (
        <p role="alert" className="text-destructive text-sm">
          Не удалось сохранить название. Попробуйте ещё раз.
        </p>
      )}
      {editable && (
        <Button type="submit" variant="accent" loading={save.isPending}>
          Сохранить
        </Button>
      )}
    </form>
  );
}

function DeleteWorkspaceDialog({
  workspaceId,
  name,
  onClose,
}: {
  workspaceId: string;
  name: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const remove = useMutation({
    mutationFn: (_: void, { client }) => deleteWorkspace(client, workspaceId),
    onSuccess: (_, __, ___, { client }) => {
      client.removeQueries({ queryKey: workspaceKeys.all(workspaceId) });
      void client.invalidateQueries({ queryKey: workspaceKeys.list() });
      toast.add({
        variant: "success",
        title: `Пространство «${name}» удалено`,
      });
      router.replace(routes.workspaces);
    },
  });

  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (open) return;
        if (remove.isPending) details.cancel();
        else onClose();
      }}
    >
      <DialogContent
        title={`Удалить «${name}»?`}
        description="Доски пространства удалятся вместе с ним. Это действие нельзя отменить."
        showClose={!remove.isPending}
      >
        <div className="flex flex-col gap-[var(--space-20)]">
          {remove.isError && (
            <p role="alert" className="text-destructive text-sm">
              Не удалось удалить пространство. Попробуйте ещё раз.
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-[var(--space-8)]">
            <Button
              variant="outline"
              disabled={remove.isPending}
              onClick={onClose}
            >
              Отмена
            </Button>
            <Button
              variant="destructive"
              loading={remove.isPending}
              onClick={() => remove.mutate()}
            >
              Удалить
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function WorkspaceSettings({ workspaceId }: { workspaceId: string }) {
  const session = useQuery({ ...authSessionQueryOptions(), enabled: false });
  const workspaces = useQuery({
    ...workspacesQueryOptions(session.data?.email ?? ""),
    enabled: session.data !== undefined,
  });
  const members = useQuery(workspaceMembersQueryOptions(workspaceId));
  const [deleting, setDeleting] = useState(false);

  const workspace = workspaces.data?.find((item) => item.id === workspaceId);
  const role = members.data?.find(
    (member) => member.userId === session.data?.userId,
  )?.role;
  const editable = role === "owner" && workspace?.personal === false;

  return (
    <>
      <PageHeader title="Настройки" />
      {workspaces.isError || members.isError ? (
        <section className="flex flex-col items-start gap-4">
          <p role="alert" className="text-destructive text-sm">
            Не удалось загрузить настройки пространства
          </p>
          <Button
            variant="outline"
            loading={workspaces.isFetching || members.isFetching}
            onClick={() => {
              if (workspaces.isError) void workspaces.refetch();
              if (members.isError) void members.refetch();
            }}
          >
            Попробовать снова
          </Button>
        </section>
      ) : !workspace || members.isPending ? (
        <SettingsSkeleton />
      ) : (
        <>
          <SettingsSection
            id="workspace-general"
            title="Основное"
            description="Название и логотип видят все участники пространства"
          >
            {!editable && (
              <p className="text-muted-foreground [font:var(--type-body-s)]">
                {workspace.personal
                  ? "Личное пространство нельзя переименовать или удалить"
                  : "Менять настройки может только владелец пространства"}
              </p>
            )}
            <WorkspaceLogo
              workspaceId={workspaceId}
              name={workspace.name}
              logoUrl={workspace.logoUrl}
              editable={editable}
            />
            <RenameWorkspaceForm
              key={workspace.name}
              workspaceId={workspaceId}
              name={workspace.name}
              editable={editable}
            />
          </SettingsSection>
          {editable && (
            <SettingsSection
              id="delete-workspace"
              title="Удаление пространства"
              description="Это действие нельзя отменить"
              centered
            >
              <Button
                variant="outline"
                className="text-destructive"
                onClick={() => setDeleting(true)}
              >
                Удалить пространство
              </Button>
            </SettingsSection>
          )}
        </>
      )}
      {deleting && workspace && (
        <DeleteWorkspaceDialog
          workspaceId={workspaceId}
          name={workspace.name}
          onClose={() => setDeleting(false)}
        />
      )}
    </>
  );
}
