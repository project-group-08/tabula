import {
  Body,
  Controller,
  Get,
  Header,
  HttpStatus,
  Inject,
  Patch,
  StandardSchemaValidationPipe,
  UseGuards,
} from "@nestjs/common";
import { ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import {
  ProfileSchema,
  UpdateProfileSchema,
  type UpdateProfile,
} from "@tabula/contracts/http/profile";

import { ApiErrorResponse } from "../../common/api-error-response.decorator.js";
import { ApiSessionResource } from "../../common/api-resource.decorator.js";
import { AuthJsonGuard, AuthOriginGuard } from "../auth/auth-request.guard.js";
import { CurrentUser } from "../auth/current-user.decorator.js";
import type { SessionUser } from "../auth/session-request.js";
import { SessionGuard } from "../auth/session.guard.js";
import { UsersService } from "./users.service.js";

@Controller("users/profile")
@ApiSessionResource("Пользователи")
@UseGuards(SessionGuard)
export class UsersController {
  constructor(@Inject(UsersService) private readonly users: UsersService) {}

  @Get()
  @ApiOperation({
    summary: "Получить профиль текущего пользователя",
    description:
      "Возвращает данные пользователя, ключ и URL аватара (null без фото), доступность отправки через Telegram (tgStatus) и настройку уведомлений (tgNotifications).",
  })
  @ApiOkResponse({
    description: "Профиль пользователя",
    standardSchema: ProfileSchema,
  })
  @Header("Cache-Control", "no-store")
  getProfile(@CurrentUser() user: SessionUser) {
    return this.users.getProfile(user);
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
  @ApiErrorResponse(
    HttpStatus.BAD_REQUEST,
    "Пустой объект, лишние поля или неверные значения",
  )
  @ApiErrorResponse(HttpStatus.FORBIDDEN, "Отсутствует или недопустим Origin")
  @ApiErrorResponse(
    HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    "Требуется Content-Type: application/json",
  )
  @UseGuards(AuthOriginGuard, AuthJsonGuard)
  @Header("Cache-Control", "no-store")
  updateProfile(
    @CurrentUser() user: SessionUser,
    @Body({
      schema: UpdateProfileSchema,
      pipes: [StandardSchemaValidationPipe],
    })
    body: UpdateProfile,
  ) {
    return this.users.updateProfile(user.id, body);
  }
}
