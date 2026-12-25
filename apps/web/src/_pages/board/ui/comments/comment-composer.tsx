"use client";

import type { Vec2 } from "apeiro";

import { CommentCard } from "./comment-card";
import { MessageForm } from "./message-form";

export function CommentComposer({
  pin,
  onSubmit,
}: {
  pin: Vec2;
  onSubmit: (text: string) => Promise<unknown>;
}) {
  return (
    <CommentCard pin={pin} label="Новый комментарий" compact>
      <MessageForm
        label="Текст комментария"
        placeholder="Добавьте комментарий"
        focusOnMount
        borderless
        onSubmit={onSubmit}
      />
    </CommentCard>
  );
}
