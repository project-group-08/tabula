import type {
  CommentAnchor,
  CommentThread,
  CreateCommentMessage,
  CreateCommentThread,
  UpdateCommentThread,
} from "@tabula/contracts/http/comments";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import {
  ApiRequestError,
  boardKeys,
  cacheCommentThread,
  createCommentThread,
  deleteCommentMessage,
  deleteCommentThread,
  editCommentMessage,
  forgetCommentThread,
  replyCommentThread,
  updateCommentThread,
} from "@/shared/api";
import { useToast } from "@/shared/ui/toast";

// Id ветки и сообщения выдаёт клиент, и повтор после обрыва уходит с теми же id:
// сервер вернёт уже созданное, а не заведёт дубль. Ответ сервера повторять бессмысленно.
const retry = (failures: number, error: Error) =>
  !(error instanceof ApiRequestError) && failures < 2;

export function useCommentActions(boardId: string) {
  const client = useQueryClient();
  const toast = useToast();
  const refetchComments = () =>
    void client.invalidateQueries({ queryKey: boardKeys.comments(boardId) });
  const onSuccess = (thread: CommentThread) => {
    client.setQueryData(
      boardKeys.comments(boardId),
      (threads: CommentThread[] | undefined) =>
        threads?.map((known) => (known.id === thread.id ? thread : known)),
    );
    refetchComments();
  };
  const failed = (title: string) => () =>
    toast.add({
      variant: "error",
      title,
      description: "Проверьте связь и попробуйте ещё раз.",
    });

  const create = useMutation({
    mutationFn: (body: CreateCommentThread) =>
      createCommentThread(boardId, body),
    retry,
    onSuccess: (thread) => {
      cacheCommentThread(client, thread);
      refetchComments();
    },
    onError: failed("Не удалось добавить комментарий"),
  });
  const reply = useMutation({
    mutationFn: ({
      threadId,
      ...body
    }: CreateCommentMessage & { threadId: string }) =>
      replyCommentThread(boardId, threadId, body),
    retry,
    onSuccess,
    onError: failed("Не удалось отправить ответ"),
  });
  const editMessage = useMutation({
    mutationFn: ({
      threadId,
      messageId,
      text,
    }: {
      threadId: string;
      messageId: string;
      text: string;
    }) => editCommentMessage(boardId, threadId, messageId, { text }),
    retry,
    onSuccess,
    onError: failed("Не удалось изменить сообщение"),
  });
  const removeMessage = useMutation({
    mutationFn: ({
      threadId,
      messageId,
    }: {
      threadId: string;
      messageId: string;
    }) => deleteCommentMessage(boardId, threadId, messageId),
    retry,
    onSuccess,
    onError: failed("Не удалось удалить сообщение"),
  });
  const removeThread = useMutation({
    mutationFn: (threadId: string) => deleteCommentThread(boardId, threadId),
    retry,
    onSuccess: (_data, threadId) =>
      forgetCommentThread(client, boardId, threadId),
    onError: failed("Не удалось удалить обсуждение"),
  });
  const update = useMutation({
    mutationFn: ({
      threadId,
      ...body
    }: UpdateCommentThread & { threadId: string; title: string }) =>
      updateCommentThread(boardId, threadId, {
        resolved: body.resolved,
        anchor: body.anchor,
      }),
    retry,
    // Значок встаёт на новое место сразу, не дожидаясь ответа; при ошибке вернётся.
    onMutate: ({ threadId, anchor }) => {
      if (!anchor) return;
      const thread = client
        .getQueryData<CommentThread[]>(boardKeys.comments(boardId))
        ?.find(({ id }) => id === threadId);
      if (thread) cacheCommentThread(client, { ...thread, anchor });
    },
    onSuccess,
    onError: (_error, { title }) => {
      refetchComments();
      failed(title)();
    },
  });

  // Id создаём до отправки, а не в mutationFn: иначе повтор ушёл бы с новым id.
  return {
    create: (
      input: { anchor: CommentAnchor; text: string },
      onCreated: (threadId: string) => void,
    ) =>
      create
        .mutateAsync({
          id: crypto.randomUUID(),
          messageId: crypto.randomUUID(),
          ...input,
        })
        .then((thread) => onCreated(thread.id)),
    reply: (threadId: string, text: string, replyToId?: string) =>
      reply.mutateAsync({ threadId, id: crypto.randomUUID(), text, replyToId }),
    edit: (threadId: string, messageId: string, text: string) =>
      editMessage.mutateAsync({ threadId, messageId, text }),
    removeMessage: (threadId: string, messageId: string) =>
      removeMessage.mutate({ threadId, messageId }),
    removeThread: (threadId: string, onRemoved: () => void) =>
      removeThread.mutate(threadId, { onSuccess: onRemoved }),
    setResolved: (threadId: string, resolved: boolean) =>
      update.mutate({
        threadId,
        resolved,
        title: resolved
          ? "Не удалось отметить обсуждение решённым"
          : "Не удалось открыть обсуждение заново",
      }),
    move: (threadId: string, anchor: CommentAnchor) =>
      update.mutate({
        threadId,
        anchor,
        title: "Не удалось перенести комментарий",
      }),
  };
}
