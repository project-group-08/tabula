import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Patch,
  StandardSchemaValidationPipe,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnsupportedMediaTypeResponse,
} from "@nestjs/swagger";
import {
  ProfileSchema,
  UpdateProfileSchema,
  type UpdateProfile,
} from "@tabula/contracts/http/profile";

import { AuthJsonGuard, AuthOriginGuard } from "../auth/auth-request.guard.js";
import { CurrentUser } from "../auth/current-user.decorator.js";
import { ACCESS_COOKIE } from "../auth/session-cookies.js";
import type { SessionUser } from "../auth/session-request.js";
import { SessionGuard } from "../auth/session.guard.js";
import { ProfileService } from "./profile.service.js";

@Controller("users/profile")
@ApiTags("Профиль пользователя")
@ApiCookieAuth(ACCESS_COOKIE)
@ApiUnauthorizedResponse({ description: "Требуется активная сессия" })
@UseGuards(SessionGuard)
export class ProfileController {
  constructor(
    @Inject(ProfileService) private readonly profiles: ProfileService,
  ) {}

  @Get()
  @ApiOperation({
    summary: "Получить профиль текущего пользователя",
    description:
      "Возвращает данные пользователя, ключ аватара, доступность отправки через Telegram (tgStatus) и настройку уведомлений (tgNotifications).",
  })
  @ApiOkResponse({
    description: "Профиль пользователя",
    standardSchema: ProfileSchema,
  })
  @Header("Cache-Control", "no-store")
  get(@CurrentUser() user: SessionUser) {
    return this.profiles.get(user.id);
  }

  @Patch()
  @ApiOperation({
    summary: "Обновить профиль текущего пользователя",
    description:
      "Передайте имя (username), настройку уведомлений в Telegram (tgNotifications) или оба поля. Остальные данные сохранятся. Заголовок Origin должен совпадать с источником приложения.",
  })
  @ApiOkResponse({
    description: "Обновлённый профиль",
    standardSchema: ProfileSchema,
  })
  @ApiBadRequestResponse({
    description: "Пустой объект, лишние поля или неверные значения",
  })
  @ApiForbiddenResponse({ description: "Отсутствует или недопустим Origin" })
  @ApiUnsupportedMediaTypeResponse({
    description: "Требуется Content-Type: application/json",
  })
  @UseGuards(AuthOriginGuard, AuthJsonGuard)
  @Header("Cache-Control", "no-store")
  update(
    @CurrentUser() user: SessionUser,
    @Body({
      schema: UpdateProfileSchema,
      pipes: [StandardSchemaValidationPipe],
    })
    body: UpdateProfile,
  ) {
    return this.profiles.update(user.id, body);
  }
}
