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
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
} from "@nestjs/swagger";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import {
  WORKSPACE_LOGO_MAX_SIZE,
  WORKSPACE_LOGO_MIME_TYPES,
} from "@tabula/contracts/common";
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
  WorkspaceMutationResponseSchema,
  WorkspaceMembersResponseSchema,
  type CreateWorkspace,
  type EditWorkspace,
} from "@tabula/contracts/http/workspaces";

import { ApiErrorResponse } from "../../common/api-error-response.decorator.js";
import {
  ApiSessionResource,
  ApiFileUpload,
  ApiUuidParam,
  binaryContent,
} from "../../common/api-resource.decorator.js";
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
@ApiSessionResource("Рабочие пространства")
@UseGuards(SessionGuard)
export class WorkspacesController {
  constructor(
    @Inject(WorkspacesService) private readonly workspaces: WorkspacesService,
    @Inject(BoardsService) private readonly boards: BoardsService,
  ) {}

  @Post()
  @ApiOperation({ summary: "Создать пространство" })
  @ApiCreatedResponse({ standardSchema: WorkspaceMutationResponseSchema })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректные параметры запроса")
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
  @ApiOperation({ summary: "Переименовать пространство" })
  @ApiUuidParam("workspaceId")
  @ApiOkResponse({ standardSchema: WorkspaceMutationResponseSchema })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректные параметры запроса")
  @ApiErrorResponse(
    HttpStatus.FORBIDDEN,
    "Недостаточно прав или недопустимый источник",
  )
  @ApiErrorResponse(HttpStatus.NOT_FOUND, "Пространство или ресурс недоступны")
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
  @ApiOperation({ summary: "Получить пространства текущего пользователя" })
  @ApiOkResponse({ standardSchema: GetWorkspacesResponseSchema })
  getAllWorkspaces(@CurrentUser() user: SessionUser) {
    return this.workspaces.getAllWorkspaces(user.id);
  }

  @Delete(":workspaceId")
  @ApiOperation({ summary: "Удалить пространство" })
  @ApiUuidParam("workspaceId")
  @ApiNoContentResponse()
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректные параметры запроса")
  @ApiErrorResponse(
    HttpStatus.FORBIDDEN,
    "Недостаточно прав или недопустимый источник",
  )
  @ApiErrorResponse(HttpStatus.NOT_FOUND, "Пространство или ресурс недоступны")
  @HttpCode(HttpStatus.NO_CONTENT)
  removeWorkspace(
    @CurrentUser() user: SessionUser,
    @Param("workspaceId", ParseUUIDPipe) workspaceId: string,
  ) {
    return this.workspaces.removeWorkspace(workspaceId, user.id);
  }

  @Put(":workspaceId/logo")
  @ApiOperation({ summary: "Загрузить логотип пространства" })
  @ApiUuidParam("workspaceId")
  @ApiFileUpload()
  @ApiErrorResponse(HttpStatus.NOT_FOUND, "Пространство или ресурс недоступны")
  @ApiErrorResponse(
    HttpStatus.CONFLICT,
    "Конфликт с текущим состоянием ресурса",
  )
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
  @ApiOperation({ summary: "Удалить логотип пространства" })
  @ApiUuidParam("workspaceId")
  @ApiNoContentResponse()
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректные параметры запроса")
  @ApiErrorResponse(
    HttpStatus.FORBIDDEN,
    "Недостаточно прав или недопустимый источник",
  )
  @ApiErrorResponse(HttpStatus.NOT_FOUND, "Пространство или ресурс недоступны")
  @UseGuards(AuthOriginGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  removeLogo(
    @CurrentUser() user: SessionUser,
    @Param("workspaceId", ParseUUIDPipe) workspaceId: string,
  ) {
    return this.workspaces.removeLogo(workspaceId, user.id);
  }

  @Get(":workspaceId/logo/:logoId")
  @ApiOperation({ summary: "Получить логотип пространства" })
  @ApiUuidParam("workspaceId")
  @ApiUuidParam("logoId")
  @ApiOkResponse({ content: binaryContent(...WORKSPACE_LOGO_MIME_TYPES) })
  @ApiResponse({ status: 304, description: "Логотип не изменился" })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректные параметры запроса")
  @ApiErrorResponse(HttpStatus.NOT_FOUND, "Пространство или ресурс недоступны")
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
  @ApiOperation({ summary: "Получить участников пространства" })
  @ApiUuidParam("workspaceId")
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректные параметры запроса")
  @ApiErrorResponse(HttpStatus.NOT_FOUND, "Пространство или ресурс недоступны")
  @ApiOkResponse({ standardSchema: WorkspaceMembersResponseSchema })
  getWorkspaceMembers(
    @CurrentUser() user: SessionUser,
    @Param("workspaceId", ParseUUIDPipe) workspaceId: string,
  ) {
    return this.workspaces.getWorkspaceMembers(workspaceId, user.id);
  }

  @Post(":workspaceId/boards")
  @ApiOperation({ summary: "Создать доску в пространстве" })
  @ApiUuidParam("workspaceId")
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректные параметры запроса")
  @ApiErrorResponse(HttpStatus.NOT_FOUND, "Пространство или ресурс недоступны")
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
  @ApiOperation({ summary: "Получить активные доски пространства" })
  @ApiUuidParam("workspaceId")
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректные параметры запроса")
  @ApiErrorResponse(HttpStatus.NOT_FOUND, "Пространство или ресурс недоступны")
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
  @ApiOperation({ summary: "Получить доски из корзины пространства" })
  @ApiUuidParam("workspaceId")
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректные параметры запроса")
  @ApiErrorResponse(HttpStatus.NOT_FOUND, "Пространство или ресурс недоступны")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ standardSchema: WorkspaceBoardTrashSchema })
  getWorkspaceBoardTrash(
    @CurrentUser() user: SessionUser,
    @Param("workspaceId", ParseUUIDPipe) workspaceId: string,
  ) {
    return this.boards.getWorkspaceBoardTrash(workspaceId, user.id);
  }

  @Delete(":workspaceId/boards/:boardId")
  @ApiOperation({ summary: "Переместить доску пространства в корзину" })
  @ApiUuidParam("workspaceId")
  @ApiUuidParam("boardId")
  @ApiNoContentResponse()
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректные параметры запроса")
  @ApiErrorResponse(
    HttpStatus.FORBIDDEN,
    "Недостаточно прав или недопустимый источник",
  )
  @ApiErrorResponse(HttpStatus.NOT_FOUND, "Пространство или ресурс недоступны")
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
