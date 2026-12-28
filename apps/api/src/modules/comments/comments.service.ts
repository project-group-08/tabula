import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { type BoardRole, canEditBoard } from "@tabula/contracts/common";
import type {
  CommentThread,
  CreateCommentMessage,
  CreateCommentThread,
  UpdateCommentMessage,
  UpdateCommentThread,
} from "@tabula/contracts/http/comments";

import { toUserSummary } from "../../common/user-summary.js";
import { Prisma } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { type BoardAccess, BoardsService } from "../boards/boards.service.js";
import { BoardEventsService } from "../boards/events/board-events.service.js";

const author = { select: { id: true, username: true } } as const;
const threadInclude = {
  creator: author,
  messages: { orderBy: { created_at: "asc" }, include: { author } },
} as const;

const COMMENT_PERMISSION = "board.comment.create";

type ThreadRecord = Prisma.CommentThreadGetPayload<{
  include: typeof threadInclude;
}>;

@Injectable()
export class CommentsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(BoardEventsService) private readonly events: BoardEventsService,
    @Inject(BoardsService) private readonly boards: BoardsService,
  ) {}

  private write<T>(
    access: BoardAccess,
    run: (tx: Prisma.TransactionClient, role: BoardRole) => Promise<T>,
  ) {
    // У временного участника даже право комментировать зависит от живой ссылки.
    if (access.role !== access.permanentRole)
      return this.boards.withBoardAccess(access, "effective", run);
    return this.prisma.$transaction((tx) => run(tx, access.role));
  }

  async list({ board }: BoardAccess): Promise<CommentThread[]> {
    const threads = await this.prisma.commentThread.findMany({
      where: { board_id: board.id },
      orderBy: { created_at: "asc" },
      include: threadInclude,
    });
    return threads.map(toThread);
  }

  async create(
    access: BoardAccess,
    body: CreateCommentThread,
  ): Promise<CommentThread> {
    const { board, user, role } = access;
    await this.requireCommentPermission(role);
    const existing = await this.findThread(body.id);
    if (existing) {
      this.sameBoard(existing, board.id);
      return this.publish(board.id, body.id);
    }

    try {
      await this.write(access, async (tx, current) => {
        if (role !== current) await this.requireCommentPermission(current, tx);
        await tx.commentThread.create({
          data: {
            id: body.id,
            board_id: board.id,
            element_id: body.anchor.elementId,
            dx: body.anchor.dx,
            dy: body.anchor.dy,
            x: body.anchor.x,
            y: body.anchor.y,
            created_by: user.id,
            messages: {
              create: {
                id: body.messageId,
                author_id: user.id,
                text: body.text,
              },
            },
          },
        });
      });
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== "P2002"
      ) {
        throw error;
      }
      const raced = await this.findThread(body.id);
      if (!raced) {
        throw new ConflictException("Сообщение с таким id уже есть");
      }
      this.sameBoard(raced, board.id);
    }
    return this.publish(board.id, body.id);
  }

  async update(
    access: BoardAccess,
    threadId: string,
    body: UpdateCommentThread,
  ): Promise<CommentThread> {
    const { board, user } = access;
    await this.write(access, async (tx, role) => {
      const thread = await this.lockThread(tx, board.id, threadId, "UPDATE");

      if (!canEditBoard(role) && thread.created_by !== user.id) {
        throw new ForbiddenException("Можно менять только свою ветку");
      }

      const { resolved, anchor } = body;
      const resolvedChanged =
        resolved !== undefined && (thread.resolved_at !== null) !== resolved;
      const anchorChanged =
        anchor !== undefined &&
        (anchor.elementId !== thread.element_id ||
          anchor.dx !== thread.dx ||
          anchor.dy !== thread.dy ||
          anchor.x !== thread.x ||
          anchor.y !== thread.y);

      if (!resolvedChanged && !anchorChanged) {
        return;
      }

      await tx.commentThread.update({
        where: { id: thread.id },
        data: {
          ...(resolvedChanged &&
            (resolved
              ? {
                  resolved_at: new Date(),
                  resolved_by: user.id,
                }
              : {
                  resolved_at: null,
                  resolved_by: null,
                })),
          ...(anchorChanged && {
            element_id: anchor.elementId,
            dx: anchor.dx,
            dy: anchor.dy,
            x: anchor.x,
            y: anchor.y,
          }),
        },
      });
    });

    return this.publish(board.id, threadId);
  }

  async deleteThread(access: BoardAccess, threadId: string) {
    const { board, user } = access;
    const thread = await this.findThread(threadId);

    if (!thread || thread.board_id !== board.id) {
      return;
    }
    if (thread.created_by !== user.id) {
      throw new ForbiddenException("Удалить можно только свою ветку");
    }

    const { count } = await this.write(access, (tx) =>
      tx.commentThread.deleteMany({
        where: { id: thread.id },
      }),
    );

    if (count > 0) {
      this.events.emit(board.id, "comment:deleted", {
        boardId: board.id,
        threadId: thread.id,
      });
    }
  }

  async reply(
    access: BoardAccess,
    threadId: string,
    body: CreateCommentMessage,
  ): Promise<CommentThread> {
    const { board, user, role } = access;
    await this.requireCommentPermission(role);
    await this.write(access, async (tx, current) => {
      if (role !== current) await this.requireCommentPermission(current, tx);
      const thread = await this.lockThread(tx, board.id, threadId, "UPDATE");
      if (hasMessage(thread, body.id)) {
        return;
      }

      if (body.replyToId !== undefined && !hasMessage(thread, body.replyToId)) {
        throw new BadRequestException(
          "Ответить можно только на сообщение этой ветки",
        );
      }

      await tx.commentMessage.create({
        data: {
          id: body.id,
          thread_id: thread.id,
          author_id: user.id,
          text: body.text,
          reply_to_id: body.replyToId ?? null,
        },
      });
    }).catch(async (error: unknown) => {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2003"
      ) {
        await this.requireThread(board.id, threadId);
        throw new BadRequestException(
          "Ответить можно только на сообщение этой ветки",
        );
      }
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== "P2002"
      ) {
        throw error;
      }

      const current = await this.requireThread(board.id, threadId);
      if (!hasMessage(current, body.id)) {
        throw new ConflictException("Сообщение с таким id уже есть");
      }
    });
    return this.publish(board.id, threadId);
  }

  async editMessage(
    access: BoardAccess,
    threadId: string,
    messageId: string,
    body: UpdateCommentMessage,
  ): Promise<CommentThread> {
    const { board, user } = access;
    await this.write(access, async (tx) => {
      const thread = await this.lockThread(tx, board.id, threadId, "UPDATE");
      const message = ownMessage(thread, messageId, user.id);

      if (message.text === body.text) {
        return;
      }

      await tx.commentMessage
        .update({
          where: { id: message.id },
          data: {
            text: body.text,
            edited_at: new Date(),
          },
        })
        .catch((error: unknown) => {
          throw error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === "P2025"
            ? new NotFoundException("Сообщение не найдено")
            : error;
        });
    });
    return this.publish(board.id, threadId);
  }

  async deleteMessage(
    access: BoardAccess,
    threadId: string,
    messageId: string,
  ): Promise<CommentThread> {
    const { board, user } = access;
    await this.write(access, async (tx) => {
      const thread = await this.lockThread(tx, board.id, threadId, "UPDATE");
      if (!hasMessage(thread, messageId)) {
        return;
      }

      const message = ownMessage(thread, messageId, user.id);
      if (thread.messages[0]?.id === message.id) {
        throw new BadRequestException(
          "Первое сообщение удаляется вместе с веткой",
        );
      }

      await tx.commentMessage.deleteMany({
        where: { id: message.id, thread_id: thread.id },
      });
    });
    return this.publish(board.id, threadId);
  }

  private async requireCommentPermission(
    role: BoardRole,
    tx: Prisma.TransactionClient = this.prisma,
  ) {
    const granted = await tx.rolePermission.findUnique({
      where: {
        role_code_permission_code: {
          role_code: role,
          permission_code: COMMENT_PERMISSION,
        },
      },
      select: { role_code: true },
    });
    if (!granted) {
      throw new ForbiddenException("Нет прав на комментарии");
    }
  }

  private async lockThread(
    tx: Prisma.TransactionClient,
    boardId: string,
    threadId: string,
    mode: "UPDATE" | "SHARE",
  ) {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM comment_threads
      WHERE id = ${threadId}::uuid AND board_id = ${boardId}::uuid
      FOR ${Prisma.raw(mode)}`;
    const thread =
      locked.length > 0
        ? await tx.commentThread.findUnique({
            where: { id: threadId },
            include: threadInclude,
          })
        : null;
    if (!thread) {
      throw new NotFoundException("Ветка не найдена");
    }
    return thread;
  }

  private findThread(threadId: string): Promise<ThreadRecord | null> {
    return this.prisma.commentThread.findUnique({
      where: { id: threadId },
      include: threadInclude,
    });
  }

  private async requireThread(boardId: string, threadId: string) {
    const thread = await this.findThread(threadId);
    if (!thread || thread.board_id !== boardId) {
      throw new NotFoundException("Ветка не найдена");
    }
    return thread;
  }

  private sameBoard(thread: ThreadRecord, boardId: string) {
    if (thread.board_id !== boardId) {
      throw new ConflictException("Ветка с таким id уже есть");
    }
  }

  private publish(boardId: string, threadId: string): Promise<CommentThread> {
    return this.prisma.$transaction(async (tx) => {
      const thread = toThread(
        await this.lockThread(tx, boardId, threadId, "SHARE"),
      );
      this.events.emit(boardId, "comment:changed", { boardId, thread });
      return thread;
    });
  }
}

function hasMessage(thread: ThreadRecord, messageId: string) {
  return thread.messages.some(({ id }) => id === messageId);
}

function ownMessage(thread: ThreadRecord, messageId: string, userId: number) {
  const message = thread.messages.find(({ id }) => id === messageId);
  if (!message) {
    throw new NotFoundException("Сообщение не найдено");
  }
  if (message.author.id !== userId) {
    throw new ForbiddenException("Менять можно только свои сообщения");
  }
  return message;
}

function toThread(record: ThreadRecord): CommentThread {
  return {
    id: record.id,
    boardId: record.board_id,
    anchor: {
      elementId: record.element_id,
      dx: record.dx,
      dy: record.dy,
      x: record.x,
      y: record.y,
    },
    createdBy: toUserSummary(record.creator),
    resolved: record.resolved_at !== null,
    createdAt: record.created_at.toISOString(),
    messages: record.messages.map((message) => ({
      id: message.id,
      author: toUserSummary(message.author),
      text: message.text,
      createdAt: message.created_at.toISOString(),
      replyToId: message.reply_to_id,
      editedAt: message.edited_at?.toISOString() ?? null,
    })),
  };
}
