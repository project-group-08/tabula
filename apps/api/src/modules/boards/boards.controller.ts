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
export class BoardsController {
  constructor(@Inject(BoardsService) private readonly boards: BoardsService) {}

  @Get(":boardId")
  @UseGuards(SessionGuard, BoardAccessGuard)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ standardSchema: BoardSchema })
  get(@CurrentBoard() access: BoardAccess) {
    return toBoard(access.board, access.role);
  }

  @Patch(":boardId")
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
  @UseGuards(AuthOriginGuard, SessionGuard, BoardAccessGuard)
  @BoardRoles(["owner"])
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async moveToTrash(@CurrentBoard() access: BoardAccess) {
    await this.boards.moveToTrash(access);
  }

  @Delete(":boardId/permanent")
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
