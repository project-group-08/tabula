"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { COMMENT_TEXT_MAX_LENGTH } from "@tabula/contracts/common";
import {
  CreateCommentMessageSchema,
  UpdateCommentMessageSchema,
  type CommentMessage,
  type UpdateCommentMessage,
} from "@tabula/contracts/http/comments";
import { ArrowUp, X } from "lucide-react";
import { useEffect, useRef, type RefObject } from "react";
import { useForm, useWatch } from "react-hook-form";

import { Button } from "@/shared/ui/button";
import { IconButton } from "@/shared/ui/icon-button";
import { Input } from "@/shared/ui/input";

const MessageTextSchema = CreateCommentMessageSchema.pick({ text: true });
const tooLong = `Не больше ${COMMENT_TEXT_MAX_LENGTH} символов`;

export function MessageForm({
  label,
  placeholder,
  focusOnMount = false,
  borderless = false,
  inputRef,
  quote,
  onCancelQuote,
  onSubmit,
}: {
  label: string;
  placeholder: string;
  focusOnMount?: boolean;
  borderless?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  quote?: CommentMessage;
  onCancelQuote?: () => void;
  onSubmit: (text: string) => Promise<unknown>;
}) {
  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors, isSubmitting },
  } = useForm<UpdateCommentMessage>({
    resolver: zodResolver(MessageTextSchema),
    defaultValues: { text: "" },
  });
  const text = useWatch({ control, name: "text" });
  const field = useRef<HTMLInputElement>(null);
  const { ref, ...textField } = register("text");
  const canSubmit = text.trim() !== "" && !isSubmitting;

  useEffect(() => {
    if (focusOnMount) field.current?.focus();
  }, [focusOnMount]);

  return (
    <form
      noValidate
      onSubmit={(event) =>
        void handleSubmit(({ text }) =>
          onSubmit(text).then(
            () => reset(),
            () => undefined,
          ),
        )(event)
      }
      className="flex flex-col gap-[var(--space-8)]"
    >
      {quote && (
        <div className="flex items-start gap-[var(--space-4)]">
          <Quote message={quote} />
          <IconButton
            aria-label="Отменить ответ"
            onClick={() => {
              onCancelQuote?.();
              inputRef?.current?.focus();
            }}
            className="size-[24px] shrink-0"
          >
            <X strokeWidth={1.5} />
          </IconButton>
        </div>
      )}
      <div className="relative flex">
        <Input
          {...textField}
          ref={(input) => {
            ref(input);
            field.current = input;
            if (inputRef) inputRef.current = input;
          }}
          aria-label={label}
          aria-invalid={errors.text ? true : undefined}
          placeholder={placeholder}
          className={`pr-[40px] ${borderless ? "h-[38px] border-transparent hover:not-disabled:not-focus:border-transparent focus:border-transparent focus:shadow-none" : ""}`}
          onKeyDown={(event) => {
            // Escape сначала снимает цитату и только потом закрывает карточку.
            if (event.key === "Escape" && quote) {
              event.preventDefault();
              onCancelQuote?.();
            }
            if (event.key !== "Escape" || quote) event.stopPropagation();
          }}
        />
        <IconButton
          type="submit"
          aria-label="Отправить"
          disabled={!canSubmit}
          className="bg-accent-solid text-accent-foreground hover:not-disabled:bg-accent-hover disabled:bg-muted-foreground/50 absolute top-1/2 right-[4px] size-[28px] -translate-y-1/2 rounded-full disabled:opacity-100"
        >
          <ArrowUp strokeWidth={2} />
        </IconButton>
      </div>
      {errors.text && (
        <p role="alert" className="text-destructive [font:var(--type-caption)]">
          {tooLong}
        </p>
      )}
    </form>
  );
}

// Цитата сообщения, на которое ответили: автор и начало текста.
export function Quote({ message }: { message: CommentMessage }) {
  return (
    <blockquote className="border-border text-muted-foreground min-w-0 flex-1 border-l-2 pl-[var(--space-8)]">
      <p className="text-foreground truncate font-medium [font:var(--type-caption)]">
        {message.author.name}
      </p>
      <p className="line-clamp-2 [overflow-wrap:anywhere] [font:var(--type-caption)]">
        {message.text}
      </p>
    </blockquote>
  );
}

// Правка своего сообщения прямо в карточке: Enter сохраняет, Escape отменяет.
export function EditForm({
  text,
  onSave,
  onCancel,
}: {
  text: string;
  onSave: (text: string) => Promise<unknown>;
  onCancel: () => void;
}) {
  const {
    register,
    handleSubmit,
    control,
    formState: { errors, isSubmitting },
  } = useForm<UpdateCommentMessage>({
    resolver: zodResolver(UpdateCommentMessageSchema),
    defaultValues: { text },
  });
  const value = useWatch({ control, name: "text" });
  const field = useRef<HTMLInputElement>(null);
  const { ref, ...textField } = register("text");
  const canSave = value.trim() !== "" && !isSubmitting;

  useEffect(() => {
    const input = field.current;
    if (!input) return;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }, []);

  return (
    <form
      noValidate
      className="flex flex-col gap-[var(--space-8)]"
      onSubmit={(event) =>
        void handleSubmit(({ text }) => onSave(text).catch(() => undefined))(
          event,
        )
      }
    >
      <Input
        {...textField}
        ref={(input) => {
          ref(input);
          field.current = input;
        }}
        aria-label="Текст сообщения"
        aria-invalid={errors.text ? true : undefined}
        onKeyDown={(event) => {
          // Escape отменяет правку, а карточку не закрывает.
          if (event.key === "Escape") {
            event.preventDefault();
            onCancel();
          }
          event.stopPropagation();
        }}
      />
      {errors.text && (
        <p role="alert" className="text-destructive [font:var(--type-caption)]">
          {tooLong}
        </p>
      )}
      <div className="flex justify-end gap-[var(--space-8)]">
        <Button variant="ghost" size="small" onClick={onCancel}>
          Отмена
        </Button>
        <Button variant="accent" size="small" type="submit" disabled={!canSave}>
          Сохранить
        </Button>
      </div>
    </form>
  );
}
