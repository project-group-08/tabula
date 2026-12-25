import type { ServerResponse } from "node:http";

import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Patch,
  Post,
  Res,
  StandardSchemaValidationPipe,
  UseGuards,
} from "@nestjs/common";
import {
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import { ThrottlerGuard } from "@nestjs/throttler";
import {
  AuthSessionSchema,
  RequestEmailLinkSchema,
  UpdateAuthProfileSchema,
  VerifyEmailLinkSchema,
  type RequestEmailLink,
  type UpdateAuthProfile,
  type VerifyEmailLink,
} from "@tabula/contracts/http/auth";

import { ApiErrorResponse } from "../../common/api-error-response.decorator.js";
import { AuthJsonGuard, AuthOriginGuard } from "./auth-request.guard.js";
import { AuthService } from "./auth.service.js";
import { CurrentUser } from "./current-user.decorator.js";
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  clearSessionCookies,
  readSessionCookie,
  setSessionCookies,
} from "./session-cookies.js";
import type { SessionUser } from "./session-request.js";
import { SessionGuard } from "./session.guard.js";
import { SessionService } from "./session.service.js";

const originRequirement =
  "Origin запроса должен совпадать с origin настроенного APP_URL.";

const sessionCookieHeaders = {
  "Set-Cookie": {
    description: `Устанавливает ${ACCESS_COOKIE} и ${REFRESH_COOKIE} с флагами HttpOnly, Secure и SameSite=Lax`,
    schema: { type: "string" },
  },
};

@Controller("auth")
@ApiTags("Авторизация")
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}

  @Post("email-link")
  @UseGuards(ThrottlerGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Запросить ссылку для входа по почте" })
  @ApiNoContentResponse({ description: "Письмо поставлено в очередь" })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректный адрес почты")
  @ApiErrorResponse(
    HttpStatus.TOO_MANY_REQUESTS,
    "Слишком много запросов ссылки",
  )
  @ApiErrorResponse(HttpStatus.SERVICE_UNAVAILABLE, "Очередь писем недоступна")
  requestEmailLink(
    @Body({
      schema: RequestEmailLinkSchema,
      pipes: [StandardSchemaValidationPipe],
    })
    body: RequestEmailLink,
  ) {
    return this.auth.requestEmailLink(body.email);
  }

  @Post("email-link/verify")
  @UseGuards(AuthOriginGuard, AuthJsonGuard, ThrottlerGuard)
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary: "Подтвердить вход по ссылке из письма",
    description: originRequirement,
  })
  @ApiOkResponse({
    description: "Профиль пользователя и новые cookie сессии",
    standardSchema: AuthSessionSchema,
    headers: sessionCookieHeaders,
  })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректный формат токена")
  @ApiErrorResponse(
    HttpStatus.UNAUTHORIZED,
    "Ссылка недействительна или истекла",
  )
  @ApiErrorResponse(HttpStatus.FORBIDDEN, "Недопустимый источник запроса")
  @ApiErrorResponse(
    HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    "Ожидается application/json",
  )
  @ApiErrorResponse(HttpStatus.TOO_MANY_REQUESTS, "Слишком много попыток входа")
  async verifyEmailLink(
    @Body({
      schema: VerifyEmailLinkSchema,
      pipes: [StandardSchemaValidationPipe],
    })
    body: VerifyEmailLink,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const { profile, credentials } = await this.auth.verifyEmailLink(
      body.token,
    );
    setSessionCookies(response, credentials);
    return profile;
  }

  @Post("refresh")
  @UseGuards(AuthOriginGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Обновить сессию", description: originRequirement })
  @ApiCookieAuth(REFRESH_COOKIE)
  @ApiNoContentResponse({
    description: "Cookie сессии заменены",
    headers: sessionCookieHeaders,
  })
  @ApiErrorResponse(
    HttpStatus.UNAUTHORIZED,
    "Refresh cookie отсутствует или сессия недействительна",
  )
  @ApiErrorResponse(HttpStatus.FORBIDDEN, "Недопустимый источник запроса")
  async refresh(
    @Headers("cookie") cookie: string | undefined,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const credentials = await this.sessions.refresh(
      readSessionCookie(cookie, REFRESH_COOKIE),
    );
    setSessionCookies(response, credentials);
  }

  @Post("logout")
  @UseGuards(AuthOriginGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary: "Выйти из сессии",
    description: `Сессия отзывается по доступным cookie ${ACCESS_COOKIE} и ${REFRESH_COOKIE}. ${originRequirement}`,
  })
  @ApiNoContentResponse({
    description: "Cookie сессии очищены",
    headers: {
      "Set-Cookie": {
        description: `Удаляет ${ACCESS_COOKIE} и ${REFRESH_COOKIE}`,
        schema: { type: "string" },
      },
    },
  })
  @ApiErrorResponse(HttpStatus.FORBIDDEN, "Недопустимый источник запроса")
  async logout(
    @Headers("cookie") cookie: string | undefined,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    await this.sessions.revoke(
      readSessionCookie(cookie, ACCESS_COOKIE),
      readSessionCookie(cookie, REFRESH_COOKIE),
    );
    clearSessionCookies(response);
  }

  @Get("session")
  @UseGuards(SessionGuard)
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Получить профиль текущей сессии" })
  @ApiCookieAuth(ACCESS_COOKIE)
  @ApiOkResponse({ standardSchema: AuthSessionSchema })
  @ApiErrorResponse(HttpStatus.UNAUTHORIZED, "Требуется активная сессия")
  getProfile(@CurrentUser() user: SessionUser) {
    return this.auth.getProfile(user);
  }

  @Patch("profile")
  @UseGuards(AuthOriginGuard, SessionGuard)
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary: "Обновить имя в профиле",
    description: originRequirement,
  })
  @ApiCookieAuth(ACCESS_COOKIE)
  @ApiOkResponse({ standardSchema: AuthSessionSchema })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректное имя пользователя")
  @ApiErrorResponse(HttpStatus.UNAUTHORIZED, "Требуется активная сессия")
  @ApiErrorResponse(HttpStatus.FORBIDDEN, "Недопустимый источник запроса")
  updateProfile(
    @CurrentUser() user: SessionUser,
    @Body({
      schema: UpdateAuthProfileSchema,
      pipes: [StandardSchemaValidationPipe],
    })
    body: UpdateAuthProfile,
  ) {
    return this.auth.updateProfile(user, body.username);
  }
}
