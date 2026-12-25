"use client";

import type {
  CommentMessage,
  CommentThread,
} from "@tabula/contracts/http/comments";
import { presenceColor } from "@tabula/contracts/ws";
import type { Vec2 } from "apeiro";
import {
  CircleCheck,
  Ellipsis,
  Pencil,
  Reply,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { useRef, useState } from "react";

import { Avatar } from "@/shared/ui/avatar";
import { Button } from "@/shared/ui/button";
import { IconButton } from "@/shared/ui/icon-button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/shared/ui/menu";
import { Tooltip } from "@/shared/ui/tooltip";

import { formatTimestamp } from "../../lib/format-date";
import { nameInitial } from "../../lib/name-initial";
import { CommentCard } from "./comment-card";
import { EditForm, MessageForm, Quote } from "./message-form";

export function CommentThreadCard({
  pin,
  pinWidth,
  thread,
  currentUserId,
  onClose,
  onReply,
  onEdit,
  onDelete,
  onDeleteThread,
  onResolve,
  onReopen,
}: {
  pin: Vec2;
  pinWidth?: number;
  thread: CommentThread;
  currentUserId: number | null;
  onClose: () => void;
  onReply: (text: string, replyToId?: string) => Promise<unknown>;
  onEdit: (messageId: string, text: string) => Promise<unknown>;
  onDelete: (messageId: string) => void;
  onDeleteThread: () => void;
  onResolve?: () => void;
  onReopen?: () => void;
}) {
  // Храним id, а не сообщение: при смене ветки цитата из старой сама пропадёт.
  const [replyToId, setReplyToId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  // Первое сообщение уходит вместе с ответами: такое удаление переспрашиваем.
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const messages = new Map(
    thread.messages.map((message) => [message.id, message]),
  );
  const quote = replyToId === null ? undefined : messages.get(replyToId);
  const replies = thread.messages.length - 1;

  return (
    <CommentCard pin={pin} pinWidth={pinWidth} label="Комментарий">
      <header className="flex items-center gap-[var(--space-4)]">
        <h2 className="min-w-0 flex-1 [font:var(--type-label)]">Комментарий</h2>
        {thread.resolved && !onReopen && (
          <span
            title="Решено"
            className="text-muted-foreground inline-flex size-[32px] items-center justify-center"
          >
            <CircleCheck aria-hidden="true" size={16} strokeWidth={1.5} />
            <span className="sr-only">Решено</span>
          </span>
        )}
        {!thread.resolved && onResolve && (
          <Tooltip label="Отметить как решённое">
            <IconButton aria-label="Отметить как решённое" onClick={onResolve}>
              <CircleCheck strokeWidth={1.5} />
            </IconButton>
          </Tooltip>
        )}
        {thread.resolved && onReopen && (
          <Button
            variant="ghost"
            size="small"
            leadingIcon={<RotateCcw strokeWidth={1.5} />}
            onClick={onReopen}
          >
            Открыть заново
          </Button>
        )}
        <Tooltip label="Закрыть">
          <IconButton aria-label="Закрыть" onClick={onClose}>
            <X strokeWidth={1.5} />
          </IconButton>
        </Tooltip>
      </header>
      <ol className="flex list-none flex-col gap-[var(--space-16)] p-0">
        {thread.messages.map((message, index) => (
          <MessageItem
            key={message.id}
            message={message}
            replied={
              message.replyToId ? messages.get(message.replyToId) : undefined
            }
            own={message.author.id === currentUserId}
            first={index === 0}
            replies={replies}
            editing={editingId === message.id}
            onReply={() => {
              setReplyToId(message.id);
              input.current?.focus();
            }}
            onStartEdit={() => setEditingId(message.id)}
            onCancelEdit={() => setEditingId(null)}
            onSave={async (text) => {
              if (text !== message.text) await onEdit(message.id, text);
              setEditingId(null);
            }}
            onDelete={() => {
              if (index > 0) onDelete(message.id);
              else if (replies > 0) setConfirmingDelete(true);
              else onDeleteThread();
            }}
          />
        ))}
      </ol>
      {confirmingDelete ? (
        <div
          role="alert"
          className="bg-muted flex flex-col gap-[var(--space-8)] rounded-[var(--radius-sm)] p-[var(--space-12)]"
        >
          <p className="[font:var(--type-body-s)]">
            Удалить обсуждение? Все ответы в нём тоже удалятся.
          </p>
          <div className="flex justify-end gap-[var(--space-8)]">
            <Button
              variant="ghost"
              size="small"
              onClick={() => setConfirmingDelete(false)}
            >
              Отмена
            </Button>
            <Button variant="destructive" size="small" onClick={onDeleteThread}>
              Удалить
            </Button>
          </div>
        </div>
      ) : (
        <MessageForm
          label="Ответ"
          placeholder="Ответить"
          inputRef={input}
          quote={quote}
          onCancelQuote={() => setReplyToId(null)}
          onSubmit={async (text) => {
            await onReply(text, quote?.id);
            setReplyToId(null);
          }}
        />
      )}
    </CommentCard>
  );
}

function MessageItem({
  message,
  replied,
  own,
  first,
  replies,
  editing,
  onReply,
  onStartEdit,
  onCancelEdit,
  onSave,
  onDelete,
}: {
  message: CommentMessage;
  replied?: CommentMessage;
  own: boolean;
  first: boolean;
  replies: number;
  editing: boolean;
  onReply: () => void;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSave: (text: string) => Promise<unknown>;
  onDelete: () => void;
}) {
  return (
    <li className="group flex gap-[var(--space-8)]">
      <span aria-hidden="true" className="flex shrink-0">
        <Avatar
          name={message.author.name}
          fallback={nameInitial(message.author.name)}
          color={presenceColor(message.author.id)}
        />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-[var(--space-4)]">
        <div className="flex items-center gap-[var(--space-4)]">
          <p className="flex min-w-0 flex-1 flex-wrap items-center gap-x-[var(--space-8)]">
            <span className="[font:var(--type-label)]">
              {message.author.name}
            </span>
            <time
              dateTime={message.createdAt}
              className="text-muted-foreground [font:var(--type-caption)]"
            >
              {formatTimestamp(new Date(message.createdAt))}
            </time>
            {message.editedAt && (
              <span className="text-muted-foreground [font:var(--type-caption)]">
                изменено
              </span>
            )}
          </p>
          {/* Кнопки видны при наведении на сообщение и при фокусе с клавиатуры; на
              тач-экране наведения нет, поэтому там они видны всегда. Открытое меню
              держит свою кнопку видимой. */}
          {!editing && (
            <>
              <Tooltip label="Ответить">
                <IconButton
                  aria-label="Ответить"
                  onClick={onReply}
                  className="size-[24px] shrink-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[popup-open]:opacity-100 [@media(hover:none)]:opacity-100"
                >
                  <Reply strokeWidth={1.5} />
                </IconButton>
              </Tooltip>
              {own && (
                <Menu>
                  <MenuTrigger
                    render={
                      <IconButton
                        aria-label="Ещё действия"
                        className="size-[24px] shrink-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[popup-open]:opacity-100 [@media(hover:none)]:opacity-100"
                      >
                        <Ellipsis strokeWidth={1.5} />
                      </IconButton>
                    }
                  />
                  {/* Меню в портале вне карточки: без пометки клик по нему её закрыл бы. */}
                  <MenuContent
                    data-comment-keep=""
                    align="end"
                    sideOffset={4}
                    className="w-[200px]"
                  >
                    <MenuItem
                      icon={<Pencil strokeWidth={1.5} />}
                      onClick={onStartEdit}
                    >
                      Изменить
                    </MenuItem>
                    <MenuItem
                      destructive
                      icon={<Trash2 strokeWidth={1.5} />}
                      onClick={onDelete}
                    >
                      {first && replies > 0 ? "Удалить обсуждение" : "Удалить"}
                    </MenuItem>
                  </MenuContent>
                </Menu>
              )}
            </>
          )}
        </div>
        {replied && <Quote message={replied} />}
        {editing ? (
          <EditForm
            text={message.text}
            onSave={onSave}
            onCancel={onCancelEdit}
          />
        ) : (
          <p className="[overflow-wrap:anywhere] whitespace-pre-wrap [font:var(--type-body-s)]">
            {message.text}
          </p>
        )}
      </div>
    </li>
  );
}
