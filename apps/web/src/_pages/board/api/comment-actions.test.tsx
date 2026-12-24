import type { CommentThread } from "@tabula/contracts/http/comments";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { boardKeys, forgetCommentThread } from "@/shared/api";
import { ToastProvider } from "@/shared/ui/toast";

import { useCommentActions } from "./comment-actions";

const boardId = "0b8f2f6c-3f8e-4c41-9a5e-6a3f1c2d4e5f";
const send = vi.hoisted(() => ({
  edit: vi.fn<() => Promise<CommentThread>>(),
  reply: vi.fn<() => Promise<CommentThread>>(),
}));

vi.mock("@/shared/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/api")>()),
  editCommentMessage: send.edit,
  replyCommentThread: send.reply,
}));

const author = { id: 1, name: "Никита" };
const message = (id: string, text: string) => ({
  id,
  author,
  text,
  createdAt: "2026-12-07T10:00:00.000Z",
});
const question = message("8aee5cc0-dedf-4ced-8f91-79c2fd3bbf34", "Вопрос");
const thread = {
  id: "5d2a9c1e-7b3f-4e8a-9c6d-2f1e0a3b4c5d",
  boardId,
  anchor: { elementId: null, dx: 0, dy: 0, x: 10, y: 20 },
  createdBy: author,
  resolved: false,
  createdAt: "2026-12-07T10:00:00.000Z",
  messages: [question],
} satisfies CommentThread;

function setup() {
  const client = new QueryClient();
  client.setQueryData(boardKeys.comments(boardId), [thread]);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
  const { result } = renderHook(() => useCommentActions(boardId), {
    wrapper,
  });
  return { client, actions: result.current };
}

it("не возвращает ветку, удалённую, пока шёл запрос", async () => {
  const { client, actions } = setup();
  let respond!: (value: CommentThread) => void;
  send.edit.mockReturnValueOnce(
    new Promise((resolve) => {
      respond = resolve;
    }),
  );

  const edited = actions.edit(thread.id, question.id, "Иначе");
  forgetCommentThread(client, boardId, thread.id);
  await act(async () => {
    respond({
      ...thread,
      messages: [{ ...question, text: "Иначе" }],
    });
    await edited;
  });

  expect(client.getQueryData(boardKeys.comments(boardId))).toEqual([]);
});

it("после ответа сервера перечитывает список, а не верит снимку из ответа", async () => {
  const { client, actions } = setup();
  send.reply.mockResolvedValueOnce({
    ...thread,
    messages: [
      ...thread.messages,
      message("1c9a3a7d-4a9f-4d52-8b4a-7b4a2d3e5f60", "Ответ"),
    ],
  });

  await act(() => actions.reply(thread.id, "Ответ"));

  expect(client.getQueryState(boardKeys.comments(boardId))?.isInvalidated).toBe(
    true,
  );
});
