"use client";

import type {
  CommentAnchor,
  CommentThread,
} from "@tabula/contracts/http/comments";
import { presenceColor } from "@tabula/contracts/ws";
import { useQuery } from "@tanstack/react-query";
import type { Vec2 } from "apeiro";
import { useBoard, useBoardState } from "apeiro/react";
import { useRef, useState } from "react";

import { commentThreadsQueryOptions } from "@/shared/api";

import { useCommentActions } from "../../api/comment-actions";
import { formatTimestamp } from "../../lib/format-date";
import { useDismiss } from "../../lib/use-dismiss";
import { useBoardSession } from "../../model/board-session";
import { useBoardUi } from "../../model/board-ui";
import { anchorAt, anchoredPoint } from "../../model/comment-anchor";
import { canManageThread, pinPeople } from "../../model/comment-thread";
import { CommentComposer } from "./comment-composer";
import {
  CommentPin,
  pinWidth,
  type PinDrag,
  type PinPerson,
  type PinPreview,
} from "./comment-pin";
import { CommentThreadCard } from "./comment-thread-card";

type Actions = ReturnType<typeof useCommentActions>;

export function CommentsLayer() {
  const session = useBoardSession();
  const { boardId, user } = session;
  const threads = useQuery(commentThreadsQueryOptions(boardId)).data ?? [];
  const draft = useBoardUi((state) => state.commentDraft);
  const openId = useBoardUi((state) => state.openThreadId);
  // Решённые видны, пока открыт их список слева.
  const showResolved = useBoardUi(
    (state) => state.sidePanel === "resolved-comments",
  );
  const close = useBoardUi((state) => state.closeComment);
  const actions = useCommentActions(boardId);

  useDismiss(draft !== null || openId !== null, close, "data-comment-keep");

  const canManage = (thread: CommentThread) => canManageThread(thread, session);
  const visible = threads.filter((thread) => showResolved || !thread.resolved);
  const open = visible.find((thread) => thread.id === openId);

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {visible.map((thread) => (
        <ThreadPin
          key={thread.id}
          thread={thread}
          open={thread.id === openId}
          movable={canManage(thread)}
          actions={actions}
        />
      ))}
      {draft && <DraftComment at={draft} user={user} actions={actions} />}
      {open && (
        <OpenThread
          key={open.id}
          thread={open}
          manageable={canManage(open)}
          currentUserId={user.id}
          actions={actions}
        />
      )}
    </div>
  );
}

function ThreadPin({
  thread,
  open,
  movable,
  actions,
}: {
  thread: CommentThread;
  open: boolean;
  movable: boolean;
  actions: Actions;
}) {
  const board = useBoard();
  const openThread = useBoardUi((state) => state.openThread);
  // Точка на доске, пока значок тащат: на сервер уходит только место, где его отпустили.
  // В ref последняя точка: отпускание может прийти раньше перерисовки после сдвига.
  const [dragAt, setDragAt] = useState<Vec2 | null>(null);
  const latest = useRef<Vec2 | null>(null);
  const at = useScreenPoint(thread.anchor, dragAt);
  const drag: PinDrag = {
    move: (from, to) => {
      const base = anchoredPoint(board.scene, thread.anchor);
      const a = board.camera.clientToWorld(from.x, from.y);
      const b = board.camera.clientToWorld(to.x, to.y);
      latest.current = { x: base.x + b.x - a.x, y: base.y + b.y - a.y };
      setDragAt(latest.current);
    },
    drop: () => {
      if (latest.current) {
        actions.move(thread.id, anchorAt(board.scene, latest.current));
      }
      latest.current = null;
      setDragAt(null);
    },
    cancel: () => {
      latest.current = null;
      setDragAt(null);
    },
  };

  return (
    <CommentPin
      at={at}
      people={pinPeopleOf(thread)}
      preview={pinPreview(thread)}
      open={open}
      muted={thread.resolved}
      onClick={() => openThread(thread.id)}
      drag={movable ? drag : undefined}
    />
  );
}

function DraftComment({
  at,
  user,
  actions,
}: {
  at: Vec2;
  user: { id: number | null; name: string };
  actions: Actions;
}) {
  const board = useBoard();
  const openThread = useBoardUi((state) => state.openThread);
  const pin = useScreenPoint(null, at);

  return (
    <>
      <CommentPin
        at={pin}
        people={[
          {
            name: user.name,
            color: user.id === null ? undefined : presenceColor(user.id),
          },
        ]}
        open
      />
      <CommentComposer
        pin={pin}
        onSubmit={(text) =>
          actions.create(
            { anchor: anchorAt(board.scene, at), text },
            openThread,
          )
        }
      />
    </>
  );
}

function OpenThread({
  thread,
  manageable,
  currentUserId,
  actions,
}: {
  thread: CommentThread;
  manageable: boolean;
  currentUserId: number | null;
  actions: Actions;
}) {
  const close = useBoardUi((state) => state.closeComment);
  const pin = useScreenPoint(thread.anchor, null);

  return (
    <CommentThreadCard
      pin={pin}
      pinWidth={pinWidth(pinPeople(thread).length)}
      thread={thread}
      currentUserId={currentUserId}
      onClose={close}
      onReply={(text, replyToId) => actions.reply(thread.id, text, replyToId)}
      onEdit={(messageId, text) => actions.edit(thread.id, messageId, text)}
      onDelete={(messageId) => actions.removeMessage(thread.id, messageId)}
      onDeleteThread={() => actions.removeThread(thread.id, close)}
      onResolve={
        manageable
          ? () => {
              actions.setResolved(thread.id, true);
              close();
            }
          : undefined
      }
      onReopen={
        manageable ? () => actions.setResolved(thread.id, false) : undefined
      }
    />
  );
}

const samePoint = (a: Vec2, b: Vec2) => a.x === b.x && a.y === b.y;

function pinPeopleOf(thread: CommentThread): [PinPerson, ...PinPerson[]] {
  const toPerson = ({ id, name }: CommentThread["createdBy"]) => ({
    name,
    color: presenceColor(id),
  });
  const [author, ...others] = pinPeople(thread);
  return [toPerson(author), ...others.map(toPerson)];
}

function pinPreview(thread: CommentThread): PinPreview | undefined {
  const [first] = thread.messages;
  if (!first) return undefined;
  return {
    time: formatTimestamp(new Date(first.createdAt)),
    dateTime: first.createdAt,
    text: first.text,
    replies: thread.messages.length - 1,
  };
}

// Значок едет за элементом и камерой; перерисовка только когда точка на экране сдвинулась.
function useScreenPoint(anchor: CommentAnchor | null, override: Vec2 | null) {
  return useBoardState(
    (editor) =>
      editor.camera.worldToScreen(
        override ??
          (anchor ? anchoredPoint(editor.scene, anchor) : { x: 0, y: 0 }),
      ),
    samePoint,
  );
}
