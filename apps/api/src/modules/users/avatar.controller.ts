import { tmpdir } from "node:os";

import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Put,
  StandardSchemaValidationPipe,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiProduces,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
  ApiUnsupportedMediaTypeResponse,
} from "@nestjs/swagger";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import {
  AVATAR_MAX_SIZE,
  AVATAR_MAX_PIXELS,
  AVATAR_MIME_TYPES,
  UserIdParamSchema,
} from "@tabula/contracts/common";
import { AvatarSchema } from "@tabula/contracts/http/profile";

import { userThrottle } from "../../common/user-throttle.js";
import { AuthOriginGuard } from "../auth/auth-request.guard.js";
import { CurrentUser } from "../auth/current-user.decorator.js";
import { ACCESS_COOKIE } from "../auth/session-cookies.js";
import type { SessionUser } from "../auth/session-request.js";
import { SessionGuard } from "../auth/session.guard.js";
import type { UploadedFile as UploadedFileData } from "../files/files.service.js";
import { AvatarService } from "./avatar.service.js";

@Controller("users")
@ApiTags("Пользователи")
@ApiCookieAuth(ACCESS_COOKIE)
@ApiUnauthorizedResponse({ description: "Требуется активная сессия" })
@UseGuards(SessionGuard)
export class AvatarController {
  constructor(@Inject(AvatarService) private readonly avatars: AvatarService) {}

  @Put("profile/avatar")
  @UseGuards(AuthOriginGuard, ThrottlerGuard)
  @Throttle(userThrottle(20))
  @UseInterceptors(
    FileInterceptor("file", {
      dest: tmpdir(),
      limits: { fileSize: AVATAR_MAX_SIZE, files: 1, fields: 0 },
    }),
  )
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary: "Загрузить или заменить свой аватар",
    description: `PNG, JPEG или WebP до 2 МБ и ${AVATAR_MAX_PIXELS} пикселей. Аватар обрезается по центру и сохраняется как WebP 512 × 512. Для анимации используется первый кадр. Требуется Origin приложения.`,
  })
  @ApiConsumes("multipart/form-data")
  @ApiBody({
    schema: {
      type: "object",
      required: ["file"],
      properties: { file: { type: "string", format: "binary" } },
    },
  })
  @ApiOkResponse({ standardSchema: AvatarSchema })
  @ApiBadRequestResponse({ description: "Требуется один файл в поле file" })
  @ApiForbiddenResponse({ description: "Недопустимый Origin" })
  @ApiConflictResponse({ description: "Аватар изменился во время загрузки" })
  @ApiPayloadTooLargeResponse({ description: "Файл больше 2 МБ" })
  @ApiUnsupportedMediaTypeResponse({
    description: "Неверный формат изображения",
  })
  @ApiTooManyRequestsResponse({ description: "Превышен лимит загрузок" })
  upload(
    @CurrentUser() user: SessionUser,
    @UploadedFile() file: UploadedFileData | undefined,
  ) {
    if (!file) throw new BadRequestException("Нет файла в поле file");
    return this.avatars.upload(user.id, file);
  }

  @Delete("profile/avatar")
  @UseGuards(AuthOriginGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: "Удалить свой аватар",
    description: "Требуется Origin приложения.",
  })
  @ApiNoContentResponse({ description: "Аватар отсутствует" })
  @ApiForbiddenResponse({ description: "Недопустимый Origin" })
  @ApiConflictResponse({ description: "Аватар изменился во время удаления" })
  remove(@CurrentUser() user: SessionUser) {
    return this.avatars.remove(user.id);
  }

  @Get(":id/avatar")
  @ApiOperation({
    summary: "Получить аватар пользователя",
    description:
      "Доступен владельцу и участникам общего пространства или активной доски.",
  })
  @ApiProduces(...AVATAR_MIME_TYPES)
  @ApiOkResponse({ schema: { type: "string", format: "binary" } })
  @ApiBadRequestResponse({ description: "Неверный идентификатор пользователя" })
  @ApiNotFoundResponse({ description: "Аватар отсутствует или недоступен" })
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  @Header("Content-Security-Policy", "default-src 'none'; sandbox")
  async read(
    @CurrentUser() user: SessionUser,
    @Param("id", {
      schema: UserIdParamSchema,
      pipes: [StandardSchemaValidationPipe],
    })
    id: number,
  ) {
    const avatar = await this.avatars.read(id, user.id);
    return new StreamableFile(avatar.stream, {
      type: avatar.mime,
      length: avatar.size,
      disposition: "inline",
    });
  }
}
