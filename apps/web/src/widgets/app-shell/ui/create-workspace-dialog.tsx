import { zodResolver } from "@hookform/resolvers/zod";
import {
  CreateWorkspaceSchema,
  type CreateWorkspace,
} from "@tabula/contracts/http/workspaces";
import { useMutation } from "@tanstack/react-query";
import { useId, useRef, type FormEvent } from "react";
import { useForm } from "react-hook-form";

import { AuthRequestError, type createWorkspace } from "@/shared/api";
import { Button } from "@/shared/ui/button";
import { Dialog, DialogContent } from "@/shared/ui/dialog";
import { Field } from "@/shared/ui/field";
import { Input } from "@/shared/ui/input";

export function CreateWorkspaceDialog({
  create,
  onClose,
  onCreated,
}: {
  create: typeof createWorkspace;
  onClose: () => void;
  onCreated: (workspace: Awaited<ReturnType<typeof createWorkspace>>) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const submitting = useRef(false);
  const hintId = useId();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<CreateWorkspace>({
    resolver: zodResolver(CreateWorkspaceSchema),
    defaultValues: { name: "" },
  });
  const save = useMutation({
    mutationFn: create,
    networkMode: "always",
  });
  const { ref, ...nameField } = register("name");
  const pending = isSubmitting || save.isPending;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    void handleSubmit(async (data) => {
      await save
        .mutateAsync(data, { onSuccess: onCreated })
        .catch(() => undefined);
    })(event).finally(() => {
      submitting.current = false;
    });
  }

  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (open) return;
        if (pending) details.cancel();
        else onClose();
      }}
    >
      <DialogContent
        title="Новое пространство"
        description="Пространство объединяет доски и людей, с которыми вы над ними работаете"
        initialFocus={inputRef}
        showClose={!pending}
      >
        <form
          className="flex flex-col gap-[var(--space-20)]"
          noValidate
          onSubmit={submit}
        >
          <div className="flex flex-col gap-2">
            <Field
              label="Название"
              error={errors.name && "Введите название до 255 символов"}
            >
              {(control) => (
                <Input
                  {...control}
                  {...nameField}
                  aria-describedby={[control["aria-describedby"], hintId]
                    .filter(Boolean)
                    .join(" ")}
                  ref={(input) => {
                    inputRef.current = input;
                    ref(input);
                  }}
                  placeholder="Например, Команда дизайна"
                  readOnly={pending}
                />
              )}
            </Field>
            <p id={hintId} className="text-muted-foreground text-sm">
              Участников пригласите после создания
            </p>
          </div>
          {save.isError && (
            <p role="alert" className="text-destructive text-sm">
              {save.error instanceof AuthRequestError &&
              save.error.status === 401
                ? "Сессия истекла. Войдите снова."
                : "Не удалось создать пространство. Попробуйте ещё раз."}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-[var(--space-8)]">
            <Button variant="outline" disabled={pending} onClick={onClose}>
              Отмена
            </Button>
            <Button type="submit" variant="accent" loading={pending}>
              Создать
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
