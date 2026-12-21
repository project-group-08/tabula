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
import { ApiOkResponse } from "@nestjs/swagger";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { BOARD_EDIT_ROLES, VersionIdSchema } from "@tabula/contracts/common";
import {
  BoardVersionPageQuerySchema,
  BoardVersionPageSchema,
  type BoardVersionPageQuery,
} from "@tabula/contracts/http/versions";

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
export class VersionsController {
  constructor(
    @Inject(VersionsService) private readonly versions: VersionsService,
  ) {}

  @Get()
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
