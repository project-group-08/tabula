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
import { BoardIdSchema } from "@tabula/contracts/common";
import {
  BoardSchema,
  CopyBoardSchema,
  UpdateBoardSchema,
  type CopyBoard,
  type UpdateBoard,
} from "@tabula/contracts/http/boards";

import { ApiErrorResponse } from "../../common/api-error-response.decorator.js";
import { ApiBoardResource } from "../../common/api-resource.decorator.js";
import { toUserSummary } from "../../common/user-summary.js";
import { userThrottle } from "../../common/user-throttle.js";
import { AuthJsonGuard, AuthOriginGuard } from "../auth/auth-request.guard.js";
import { CurrentUser } from "../auth/current-user.decorator.js";
import type { SessionUser } from "../auth/session-request.js";
import { SessionGuard } from "../auth/session.guard.js";
import {
  BoardAccessGuard,
  BoardRoles,
  CurrentBoard,
} from "./access/board-access.guard.js";
import { type BoardAccess, BoardsService, toBoard } from "./boards.service.js";

const copyThrottle = userThrottle(30);

@Controller("boards")
@ApiBoardResource("Доски")
export class BoardsController {
  constructor(@Inject(BoardsService) private readonly boards: BoardsService) {}

  @Get(":boardId")
  @ApiOperation({ summary: "Получить доску" })
  @UseGuards(SessionGuard, BoardAccessGuard)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ standardSchema: BoardSchema })
  get(@CurrentBoard() access: BoardAccess) {
    return toBoard(access.board, access.role);
  }

  @Patch(":boardId")
  @ApiOperation({ summary: "Переименовать доску" })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректные параметры запроса")
  @ApiErrorResponse(
    HttpStatus.FORBIDDEN,
    "Недостаточно прав или недопустимый источник",
  )
  @ApiErrorResponse(
    HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    "Требуется application/json",
  )
  @UseGuards(AuthOriginGuard, AuthJsonGuard, SessionGuard, BoardAccessGuard)
  @BoardRoles(["owner"])
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ standardSchema: BoardSchema })
  rename(
    @CurrentBoard() access: BoardAccess,
    @Body({ schema: UpdateBoardSchema, pipes: [StandardSchemaValidationPipe] })
    body: UpdateBoard,
  ) {
    return this.boards.rename(access, body.title);
  }

  @Post(":boardId/copy")
  @ApiOperation({ summary: "Скопировать доску" })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректные параметры запроса")
  @ApiErrorResponse(
    HttpStatus.FORBIDDEN,
    "Недостаточно прав или недопустимый источник",
  )
  @ApiErrorResponse(
    HttpStatus.CONFLICT,
    "Конфликт с текущим состоянием ресурса",
  )
  @ApiErrorResponse(
    HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    "Требуется application/json",
  )
  @ApiErrorResponse(HttpStatus.TOO_MANY_REQUESTS, "Слишком много запросов")
  @UseGuards(
    AuthOriginGuard,
    AuthJsonGuard,
    SessionGuard,
    BoardAccessGuard,
    ThrottlerGuard,
  )
  @Throttle(copyThrottle)
  @Header("Cache-Control", "no-store")
  @ApiCreatedResponse({ standardSchema: BoardSchema })
  copy(
    @CurrentBoard() access: BoardAccess,
    @Body({ schema: CopyBoardSchema, pipes: [StandardSchemaValidationPipe] })
    body: CopyBoard,
  ) {
    return this.boards.copy(access, body);
  }

  @Delete(":boardId")
  @ApiOperation({ summary: "Переместить доску в корзину" })
  @ApiErrorResponse(
    HttpStatus.FORBIDDEN,
    "Недостаточно прав или недопустимый источник",
  )
  @UseGuards(AuthOriginGuard, SessionGuard, BoardAccessGuard)
  @BoardRoles(["owner"])
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async moveToTrash(@CurrentBoard() access: BoardAccess) {
    await this.boards.moveToTrash(access);
  }

  @Delete(":boardId/permanent")
  @ApiOperation({ summary: "Удалить доску из корзины навсегда" })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректные параметры запроса")
  @ApiErrorResponse(
    HttpStatus.FORBIDDEN,
    "Недостаточно прав или недопустимый источник",
  )
  @ApiErrorResponse(
    HttpStatus.CONFLICT,
    "Конфликт с текущим состоянием ресурса",
  )
  @UseGuards(AuthOriginGuard, SessionGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async deletePermanently(
    @CurrentUser() user: SessionUser,
    @Param("boardId", {
      schema: BoardIdSchema,
      pipes: [StandardSchemaValidationPipe],
    })
    boardId: string,
  ) {
    await this.boards.deletePermanently(toUserSummary(user), boardId);
  }

  @Post(":boardId/restore")
  @ApiOperation({ summary: "Восстановить доску из корзины" })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректные параметры запроса")
  @ApiErrorResponse(
    HttpStatus.FORBIDDEN,
    "Недостаточно прав или недопустимый источник",
  )
  @UseGuards(AuthOriginGuard, SessionGuard)
  @Header("Cache-Control", "no-store")
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ standardSchema: BoardSchema })
  restoreFromTrash(
    @CurrentUser() user: SessionUser,
    @Param("boardId", {
      schema: BoardIdSchema,
      pipes: [StandardSchemaValidationPipe],
    })
    boardId: string,
  ) {
    return this.boards.restoreFromTrash(toUserSummary(user), boardId);
  }
}
