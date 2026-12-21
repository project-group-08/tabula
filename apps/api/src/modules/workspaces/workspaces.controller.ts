import type { ServerResponse } from "node:http";
import { tmpdir } from "node:os";

import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
  StandardSchemaValidationPipe,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiCreatedResponse, ApiOkResponse } from "@nestjs/swagger";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { WORKSPACE_LOGO_MAX_SIZE } from "@tabula/contracts/common";
import {
  BoardListPageSchema,
  BoardListQuerySchema,
  BoardSchema,
  CreateBoardSchema,
  WorkspaceBoardTrashSchema,
  type BoardListQuery,
  type CreateBoard,
} from "@tabula/contracts/http/boards";
import {
  CreateWorkspaceSchema,
  EditWorkspaceSchema,
  GetWorkspacesResponseSchema,
  WorkspaceLogoSchema,
  WorkspaceMembersResponseSchema,
  type CreateWorkspace,
  type EditWorkspace,
} from "@tabula/contracts/http/workspaces";

import { toUserSummary } from "../../common/user-summary.js";
import { userThrottle } from "../../common/user-throttle.js";
import { AuthJsonGuard, AuthOriginGuard } from "../auth/auth-request.guard.js";
import { CurrentUser } from "../auth/current-user.decorator.js";
import type { SessionUser } from "../auth/session-request.js";
import { SessionGuard } from "../auth/session.guard.js";
import { BoardsService } from "../boards/boards.service.js";
import { matchesEntityTag } from "../files/entity-tag.js";
import type { UploadedFile as UploadedFileData } from "../files/files.service.js";
import { WorkspacesService } from "./workspaces.service.js";

const createBoardThrottle = userThrottle(30);

@Controller("workspaces")
@UseGuards(SessionGuard)
export class WorkspacesController {
  constructor(
    @Inject(WorkspacesService) private readonly workspaces: WorkspacesService,
    @Inject(BoardsService) private readonly boards: BoardsService,
  ) {}

  @Post()
  createWorkspace(
    @CurrentUser() user: SessionUser,
    @Body({
      schema: CreateWorkspaceSchema,
      pipes: [StandardSchemaValidationPipe],
    })
    body: CreateWorkspace,
  ) {
    return this.workspaces.createWorkspace(body.name, user.id);
  }

  @Patch(":workspaceId")
  editWorkspace(
    @CurrentUser() user: SessionUser,
    @Param("workspaceId", ParseUUIDPipe) workspaceId: string,
    @Body({
      schema: EditWorkspaceSchema,
      pipes: [StandardSchemaValidationPipe],
    })
    body: EditWorkspace,
  ) {
    return this.workspaces.editWorkspace(workspaceId, body.name, user.id);
  }

  @Get()
  @ApiOkResponse({ standardSchema: GetWorkspacesResponseSchema })
  getAllWorkspaces(@CurrentUser() user: SessionUser) {
    return this.workspaces.getAllWorkspaces(user.id);
  }

  @Delete(":workspaceId")
  @HttpCode(HttpStatus.NO_CONTENT)
  removeWorkspace(
    @CurrentUser() user: SessionUser,
    @Param("workspaceId", ParseUUIDPipe) workspaceId: string,
  ) {
    return this.workspaces.removeWorkspace(workspaceId, user.id);
  }

  @Put(":workspaceId/logo")
  @UseGuards(AuthOriginGuard, ThrottlerGuard)
  @Throttle(userThrottle(20))
  @UseInterceptors(
    FileInterceptor("file", {
      dest: tmpdir(),
      limits: { fileSize: WORKSPACE_LOGO_MAX_SIZE, files: 1, fields: 0 },
    }),
  )
  @ApiOkResponse({ standardSchema: WorkspaceLogoSchema })
  uploadLogo(
    @CurrentUser() user: SessionUser,
    @Param("workspaceId") workspaceId: string,
    @UploadedFile() file: UploadedFileData | undefined,
  ) {
    if (!file) {
      throw new BadRequestException("Нет файла в поле file");
    }
    return this.workspaces.uploadLogo(workspaceId, user.id, file);
  }

  @Delete(":workspaceId/logo")
  @UseGuards(AuthOriginGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  removeLogo(
    @CurrentUser() user: SessionUser,
    @Param("workspaceId", ParseUUIDPipe) workspaceId: string,
  ) {
    return this.workspaces.removeLogo(workspaceId, user.id);
  }

  @Get(":workspaceId/logo/:logoId")
  async readLogo(
    @CurrentUser() user: SessionUser,
    @Param("workspaceId", ParseUUIDPipe) workspaceId: string,
    @Param("logoId", ParseUUIDPipe) logoId: string,
    @Headers("if-none-match") ifNoneMatch: string | undefined,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const logo = await this.workspaces.readLogo(workspaceId, logoId, user.id);
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; sandbox",
    );
    response.setHeader("Cache-Control", "private, no-cache");
    response.setHeader("ETag", `"${logoId}"`);
    if (matchesEntityTag(ifNoneMatch, logoId)) {
      logo.stream.destroy();
      response.statusCode = HttpStatus.NOT_MODIFIED;
      return;
    }
    return new StreamableFile(logo.stream, {
      type: logo.mime,
      length: logo.size,
      disposition: "inline",
    });
  }

  @Get(":workspaceId/members")
  @ApiOkResponse({ standardSchema: WorkspaceMembersResponseSchema })
  getWorkspaceMembers(
    @CurrentUser() user: SessionUser,
    @Param("workspaceId", ParseUUIDPipe) workspaceId: string,
  ) {
    return this.workspaces.getWorkspaceMembers(workspaceId, user.id);
  }

  @Post(":workspaceId/boards")
  @UseGuards(AuthOriginGuard, AuthJsonGuard, ThrottlerGuard)
  @Throttle(createBoardThrottle)
  @Header("Cache-Control", "no-store")
  @ApiCreatedResponse({ standardSchema: BoardSchema })
  createBoard(
    @CurrentUser() user: SessionUser,
    @Param("workspaceId", ParseUUIDPipe) workspaceId: string,
    @Body({ schema: CreateBoardSchema, pipes: [StandardSchemaValidationPipe] })
    body: CreateBoard,
  ) {
    return this.boards.create(toUserSummary(user), workspaceId, body);
  }

  @Get(":workspaceId/boards")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ standardSchema: BoardListPageSchema })
  getBoards(
    @CurrentUser() user: SessionUser,
    @Param("workspaceId", ParseUUIDPipe) workspaceId: string,
    @Query({
      schema: BoardListQuerySchema,
      pipes: [StandardSchemaValidationPipe],
    })
    query: BoardListQuery,
  ) {
    return this.boards.list(toUserSummary(user), workspaceId, query);
  }

  @Get(":workspaceId/boards/trash")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ standardSchema: WorkspaceBoardTrashSchema })
  getWorkspaceBoardTrash(
    @CurrentUser() user: SessionUser,
    @Param("workspaceId", ParseUUIDPipe) workspaceId: string,
  ) {
    return this.boards.getWorkspaceBoardTrash(workspaceId, user.id);
  }

  @Delete(":workspaceId/boards/:boardId")
  @UseGuards(AuthOriginGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteBoard(
    @CurrentUser() user: SessionUser,
    @Param("workspaceId", ParseUUIDPipe) workspaceId: string,
    @Param("boardId", ParseUUIDPipe) boardId: string,
  ) {
    return this.boards.deleteBoard(workspaceId, boardId, toUserSummary(user));
  }
}
