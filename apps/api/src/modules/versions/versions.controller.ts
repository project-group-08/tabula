import {
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
  StandardSchemaValidationPipe,
  StreamableFile,
  UseGuards,
} from "@nestjs/common";
import {
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
} from "@nestjs/swagger";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { BOARD_EDIT_ROLES, VersionIdSchema } from "@tabula/contracts/common";
import {
  BoardVersionPageQuerySchema,
  BoardVersionPageSchema,
  type BoardVersionPageQuery,
} from "@tabula/contracts/http/versions";

import { ApiErrorResponse } from "../../common/api-error-response.decorator.js";
import {
  ApiBoardResource,
  binaryContent,
} from "../../common/api-resource.decorator.js";
import { userThrottle } from "../../common/user-throttle.js";
import { AuthOriginGuard } from "../auth/auth-request.guard.js";
import { SessionGuard } from "../auth/session.guard.js";
import {
  BoardAccessGuard,
  BoardRoles,
  CurrentBoard,
} from "../boards/access/board-access.guard.js";
import type { BoardAccess } from "../boards/boards.service.js";
import { VersionsService } from "./versions.service.js";

const versionIdParam = {
  schema: VersionIdSchema,
  pipes: [StandardSchemaValidationPipe],
};

@Controller("boards/:boardId/versions")
@ApiBoardResource("Версии доски")
export class VersionsController {
  constructor(
    @Inject(VersionsService) private readonly versions: VersionsService,
  ) {}

  @Get()
  @ApiOperation({ summary: "Получить версии доски" })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректные параметры запроса")
  @UseGuards(SessionGuard, BoardAccessGuard)
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ standardSchema: BoardVersionPageSchema })
  list(
    @CurrentBoard() access: BoardAccess,
    @Query({
      schema: BoardVersionPageQuerySchema,
      pipes: [StandardSchemaValidationPipe],
    })
    query: BoardVersionPageQuery,
  ) {
    return this.versions.list(access, query.cursor);
  }

  @Get(":versionId/snapshot")
  @ApiOperation({ summary: "Получить снимок версии доски" })
  @ApiOkResponse({ content: binaryContent("application/octet-stream") })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректные параметры запроса")
  @UseGuards(SessionGuard, BoardAccessGuard)
  @Header("Cache-Control", "no-store")
  async snapshot(
    @CurrentBoard() access: BoardAccess,
    @Param("versionId", versionIdParam) versionId: string,
  ) {
    const snapshot = await this.versions.snapshot(access, versionId);
    return new StreamableFile(snapshot, { type: "application/octet-stream" });
  }

  @Post(":versionId/restore")
  @ApiOperation({ summary: "Восстановить версию доски" })
  @ApiErrorResponse(
    HttpStatus.CONFLICT,
    "После восстановления доска будет слишком большой",
  )
  @ApiErrorResponse(HttpStatus.SERVICE_UNAVAILABLE, "Доска недоступна")
  @ApiNoContentResponse()
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректные параметры запроса")
  @ApiErrorResponse(
    HttpStatus.FORBIDDEN,
    "Недостаточно прав или недопустимый источник",
  )
  @ApiErrorResponse(HttpStatus.TOO_MANY_REQUESTS, "Слишком много запросов")
  @UseGuards(AuthOriginGuard, SessionGuard, ThrottlerGuard, BoardAccessGuard)
  @Throttle(userThrottle(10))
  @BoardRoles(BOARD_EDIT_ROLES)
  @HttpCode(HttpStatus.NO_CONTENT)
  restore(
    @CurrentBoard() access: BoardAccess,
    @Param("versionId", versionIdParam) versionId: string,
  ) {
    return this.versions.restore(access, versionId);
  }
}
