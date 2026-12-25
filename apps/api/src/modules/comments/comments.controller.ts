import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  StandardSchemaValidationPipe,
  UseGuards,
} from "@nestjs/common";
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
} from "@nestjs/swagger";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import {
  CommentMessageIdSchema,
  CommentThreadIdSchema,
} from "@tabula/contracts/common";
import {
  CommentThreadSchema,
  CreateCommentMessageSchema,
  CreateCommentThreadSchema,
  UpdateCommentMessageSchema,
  UpdateCommentThreadSchema,
  type CreateCommentMessage,
  type CreateCommentThread,
  type UpdateCommentMessage,
  type UpdateCommentThread,
} from "@tabula/contracts/http/comments";

import { ApiErrorResponse } from "../../common/api-error-response.decorator.js";
import { ApiBoardResource } from "../../common/api-resource.decorator.js";
import { userThrottle } from "../../common/user-throttle.js";
import { AuthJsonGuard, AuthOriginGuard } from "../auth/auth-request.guard.js";
import { SessionGuard } from "../auth/session.guard.js";
import {
  BoardAccessGuard,
  CurrentBoard,
} from "../boards/access/board-access.guard.js";
import type { BoardAccess } from "../boards/boards.service.js";
import { CommentsService } from "./comments.service.js";

const threadIdParam = {
  schema: CommentThreadIdSchema,
  pipes: [StandardSchemaValidationPipe],
};
const messageIdParam = {
  schema: CommentMessageIdSchema,
  pipes: [StandardSchemaValidationPipe],
};

@Controller("boards/:boardId/comments")
@ApiBoardResource("Комментарии")
@Throttle(userThrottle(30))
export class CommentsController {
  constructor(
    @Inject(CommentsService) private readonly comments: CommentsService,
  ) {}

  @Get()
  @ApiOperation({ summary: "Получить ветки комментариев" })
  @UseGuards(SessionGuard, BoardAccessGuard)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ standardSchema: CommentThreadSchema.array() })
  list(@CurrentBoard() access: BoardAccess) {
    return this.comments.list(access);
  }

  @Post()
  @ApiOperation({ summary: "Создать ветку комментариев" })
  @ApiErrorResponse(
    HttpStatus.CONFLICT,
    "Идентификатор ветки или сообщения уже занят",
  )
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректные параметры запроса")
  @ApiErrorResponse(
    HttpStatus.FORBIDDEN,
    "Недостаточно прав или недопустимый источник",
  )
  @ApiErrorResponse(HttpStatus.TOO_MANY_REQUESTS, "Слишком много запросов")
  @ApiErrorResponse(
    HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    "Требуется application/json",
  )
  @UseGuards(
    AuthOriginGuard,
    AuthJsonGuard,
    SessionGuard,
    ThrottlerGuard,
    BoardAccessGuard,
  )
  @Header("Cache-Control", "no-store")
  @ApiCreatedResponse({ standardSchema: CommentThreadSchema })
  create(
    @CurrentBoard() access: BoardAccess,
    @Body({
      schema: CreateCommentThreadSchema,
      pipes: [StandardSchemaValidationPipe],
    })
    body: CreateCommentThread,
  ) {
    return this.comments.create(access, body);
  }

  @Post(":threadId/messages")
  @ApiOperation({ summary: "Ответить в ветке" })
  @ApiErrorResponse(HttpStatus.CONFLICT, "Идентификатор сообщения уже занят")
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректные параметры запроса")
  @ApiErrorResponse(
    HttpStatus.FORBIDDEN,
    "Недостаточно прав или недопустимый источник",
  )
  @ApiErrorResponse(HttpStatus.TOO_MANY_REQUESTS, "Слишком много запросов")
  @ApiErrorResponse(
    HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    "Требуется application/json",
  )
  @UseGuards(
    AuthOriginGuard,
    AuthJsonGuard,
    SessionGuard,
    ThrottlerGuard,
    BoardAccessGuard,
  )
  @Header("Cache-Control", "no-store")
  @ApiCreatedResponse({ standardSchema: CommentThreadSchema })
  reply(
    @CurrentBoard() access: BoardAccess,
    @Param("threadId", threadIdParam) threadId: string,
    @Body({
      schema: CreateCommentMessageSchema,
      pipes: [StandardSchemaValidationPipe],
    })
    body: CreateCommentMessage,
  ) {
    return this.comments.reply(access, threadId, body);
  }

  @Patch(":threadId")
  @ApiOperation({ summary: "Изменить ветку комментариев" })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректные параметры запроса")
  @ApiErrorResponse(
    HttpStatus.FORBIDDEN,
    "Недостаточно прав или недопустимый источник",
  )
  @ApiErrorResponse(HttpStatus.TOO_MANY_REQUESTS, "Слишком много запросов")
  @ApiErrorResponse(
    HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    "Требуется application/json",
  )
  @UseGuards(
    AuthOriginGuard,
    AuthJsonGuard,
    SessionGuard,
    ThrottlerGuard,
    BoardAccessGuard,
  )
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ standardSchema: CommentThreadSchema })
  update(
    @CurrentBoard() access: BoardAccess,
    @Param("threadId", threadIdParam) threadId: string,
    @Body({
      schema: UpdateCommentThreadSchema,
      pipes: [StandardSchemaValidationPipe],
    })
    body: UpdateCommentThread,
  ) {
    return this.comments.update(access, threadId, body);
  }

  @Delete(":threadId")
  @ApiOperation({ summary: "Удалить ветку комментариев" })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректные параметры запроса")
  @ApiErrorResponse(
    HttpStatus.FORBIDDEN,
    "Недостаточно прав или недопустимый источник",
  )
  @ApiErrorResponse(HttpStatus.TOO_MANY_REQUESTS, "Слишком много запросов")
  @UseGuards(AuthOriginGuard, SessionGuard, ThrottlerGuard, BoardAccessGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async removeThread(
    @CurrentBoard() access: BoardAccess,
    @Param("threadId", threadIdParam) threadId: string,
  ) {
    await this.comments.deleteThread(access, threadId);
  }

  @Patch(":threadId/messages/:messageId")
  @ApiOperation({ summary: "Изменить сообщение" })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректные параметры запроса")
  @ApiErrorResponse(
    HttpStatus.FORBIDDEN,
    "Недостаточно прав или недопустимый источник",
  )
  @ApiErrorResponse(HttpStatus.TOO_MANY_REQUESTS, "Слишком много запросов")
  @ApiErrorResponse(
    HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    "Требуется application/json",
  )
  @UseGuards(
    AuthOriginGuard,
    AuthJsonGuard,
    SessionGuard,
    ThrottlerGuard,
    BoardAccessGuard,
  )
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ standardSchema: CommentThreadSchema })
  editMessage(
    @CurrentBoard() access: BoardAccess,
    @Param("threadId", threadIdParam) threadId: string,
    @Param("messageId", messageIdParam) messageId: string,
    @Body({
      schema: UpdateCommentMessageSchema,
      pipes: [StandardSchemaValidationPipe],
    })
    body: UpdateCommentMessage,
  ) {
    return this.comments.editMessage(access, threadId, messageId, body);
  }

  @Delete(":threadId/messages/:messageId")
  @ApiOperation({ summary: "Удалить сообщение" })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректные параметры запроса")
  @ApiErrorResponse(
    HttpStatus.FORBIDDEN,
    "Недостаточно прав или недопустимый источник",
  )
  @ApiErrorResponse(HttpStatus.TOO_MANY_REQUESTS, "Слишком много запросов")
  @UseGuards(AuthOriginGuard, SessionGuard, ThrottlerGuard, BoardAccessGuard)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ standardSchema: CommentThreadSchema })
  removeMessage(
    @CurrentBoard() access: BoardAccess,
    @Param("threadId", threadIdParam) threadId: string,
    @Param("messageId", messageIdParam) messageId: string,
  ) {
    return this.comments.deleteMessage(access, threadId, messageId);
  }
}
