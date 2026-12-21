"use client";

import type { CommentThread } from "@tabula/contracts/http/comments";
import { presenceColor } from "@tabula/contracts/ws";
import { useQuery } from "@tanstack/react-query";
import { useBoard } from "apeiro/react";
import { MessageCircleCheck, RotateCcw } from "lucide-react";

import { commentThreadsQueryOptions } from "@/shared/api";
import { Avatar } from "@/shared/ui/avatar";
import { Button } from "@/shared/ui/button";
import { EmptyState } from "@/shared/ui/empty-state";
import { IconButton } from "@/shared/ui/icon-button";
import { Skeleton } from "@/shared/ui/skeleton";
import { Tooltip } from "@/shared/ui/tooltip";

import { useCommentActions } from "../../api/comment-actions";
import { SIDE_PANEL_INSET } from "../../config/side-panel";
import { cameraCenteredOn } from "../../lib/camera";
import { replyCount } from "../../lib/counts";
import { formatTimestamp } from "../../lib/format-date";
import { nameInitial } from "../../lib/name-initial";
import { useBoardSession } from "../../model/board-session";
import { useBoardUi } from "../../model/board-ui";
import { anchoredPoint } from "../../model/comment-anchor";
import { canManageThread, lastActivityAt } from "../../model/comment-thread";
import { SidePanel } from "../side-panel/side-panel";

export function ResolvedCommentsPanel() {
  const open = useBoardUi((state) => state.sidePanel === "resolved-comments");
  if (!open) return null;
  return <ResolvedCommentsView />;
}

function ResolvedCommentsView() {
  const session = useBoardSession();
  const board = useBoard();
  const threads = useQuery(commentThreadsQueryOptions(session.boardId));
  const openId = useBoardUi((state) => state.openThreadId);
  const commentOpen = useBoardUi(
    (state) => state.openThreadId !== null || state.commentDraft !== null,
  );
  const openThread = useBoardUi((state) => state.openThread);
  const close = useBoardUi((state) => state.closeResolvedComments);
  const actions = useCommentActions(session.boardId);
  const resolved = (threads.data ?? [])
    .filter((thread) => thread.resolved)
    // Свежие обсуждения сверху.
    .sort((a, b) => lastActivityAt(b).localeCompare(lastActivityAt(a)));

  // Камера плавно едет к значку, а карточка ветки открывается рядом с ним, справа от
  // панели, и едет вместе со значком: так видно, откуда взялся комментарий.
  const show = (thread: CommentThread) => {
    board.camera.animateTo(
      cameraCenteredOn(
        board.camera,
        anchoredPoint(board.scene, thread.anchor),
        SIDE_PANEL_INSET,
      ),
    );
    openThread(thread.id);
  };

  return (
    // Клик по панели не закрывает открытую карточку: так её ветку можно вернуть в
    // работу или перейти к соседней, не теряя карточку.
    <SidePanel
      data-comment-keep=""
      title="Решённые комментарии"
      onClose={close}
      closeOnEscape={!commentOpen}
    >
      {threads.isPending && (
        <output
          aria-label="Загружаем комментарии"
          className="flex flex-col gap-[var(--space-8)] px-[var(--space-8)]"
        >
          {[0, 1, 2].map((row) => (
            <Skeleton key={row} className="h-[64px] w-full" />
          ))}
        </output>
      )}
      {threads.isError && (
        <div className="flex flex-col items-start gap-[var(--space-8)] px-[var(--space-8)]">
          <p className="text-muted-foreground [font:var(--type-body-s)]">
            Не удалось загрузить комментарии
          </p>
          <Button
            variant="outline"
            size="small"
            onClick={() => void threads.refetch()}
          >
            Повторить
          </Button>
        </div>
      )}
      {threads.isSuccess && resolved.length === 0 && (
        <EmptyState
          as="h3"
          icon={<MessageCircleCheck strokeWidth={1.5} />}
          title="Решённых комментариев нет"
          description="Отметьте обсуждение «Решено», и оно переедет сюда"
          className="py-[var(--space-24)]"
        />
      )}
      {resolved.length > 0 && (
        <ol className="flex list-none flex-col gap-[var(--space-2)] p-0">
          {resolved.map((thread) => (
            <li key={thread.id}>
              <ResolvedThreadRow
                thread={thread}
                selected={thread.id === openId}
                onShow={() => show(thread)}
                onReopen={
                  canManageThread(thread, session)
                    ? () => actions.setResolved(thread.id, false)
                    : undefined
                }
              />
            </li>
          ))}
        </ol>
      )}
    </SidePanel>
  );
}

function ResolvedThreadRow({
  thread,
  selected,
  onShow,
  onReopen,
}: {
  thread: CommentThread;
  selected: boolean;
  onShow: () => void;
  onReopen?: () => void;
}) {
  const first = thread.messages[0];
  const { id: authorId, name: author } = first?.author ?? thread.createdBy;
  const replies = Math.max(0, thread.messages.length - 1);
  const time = lastActivityAt(thread);

  return (
    // Строка целиком — кнопка «показать на холсте»; кнопка «Открыть заново» лежит
    // поверх неё, а не внутри: вложенные кнопки недопустимы.
    <div
      className={`hover:bg-muted relative flex gap-[var(--space-8)] rounded-[var(--radius-sm)] p-[var(--space-8)] ${selected ? "bg-muted" : ""}`}
    >
      <button
        type="button"
        aria-pressed={selected}
        aria-label={`Показать на холсте: ${author}, ${first?.text ?? ""}`}
        onClick={onShow}
        className="absolute inset-0 cursor-pointer rounded-[var(--radius-sm)] border-0 bg-transparent p-0 focus-visible:shadow-[var(--shadow-focus)] focus-visible:outline-2 focus-visible:outline-transparent"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none flex shrink-0 self-start"
      >
        <Avatar
          name={author}
          fallback={nameInitial(author)}
          color={presenceColor(authorId)}
        />
      </span>
      <div
        aria-hidden="true"
        className="pointer-events-none flex min-w-0 flex-1 flex-col gap-[var(--space-2)]"
      >
        <p className="flex min-w-0 items-baseline gap-[var(--space-8)]">
          <span className="truncate [font:var(--type-label)]">{author}</span>
          <time
            dateTime={time}
            className="text-muted-foreground shrink-0 [font:var(--type-caption)]"
          >
            {formatTimestamp(new Date(time))}
          </time>
        </p>
        {first && (
          <p className="line-clamp-2 [overflow-wrap:anywhere] [font:var(--type-body-s)]">
            {first.text}
          </p>
        )}
        {replies > 0 && (
          <p className="text-muted-foreground [font:var(--type-caption)]">
            {replyCount(replies)}
          </p>
        )}
      </div>
      {onReopen && (
        <Tooltip label="Открыть заново" side="right">
          <IconButton
            aria-label={`Открыть заново: ${author}`}
            className="relative shrink-0"
            onClick={onReopen}
          >
            <RotateCcw strokeWidth={1.5} />
          </IconButton>
        </Tooltip>
      )}
    </div>
  );
}
