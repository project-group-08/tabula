import {
  applyDecorators,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  StandardSchemaValidationPipe,
  UseGuards,
} from "@nestjs/common";
import {
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import {
  CreateInvitesSchema,
  InviteErrorSchema,
  InviteAcceptedSchema,
  InviteIdSchema,
  InviteListSchema,
  InviteParamsSchema,
  InvitePreviewSchema,
  InviteResultsSchema,
  InviteTokenSchema,
  OpenBoardSchema,
  ShareLinkInputSchema,
  ShareLinkSchema,
  type CreateInvites,
  type InviteParams,
  type InviteToken,
  type ShareLinkInput,
} from "@tabula/contracts/http/invites";

import { AuthJsonGuard, AuthOriginGuard } from "../auth/auth-request.guard.js";
import {
  CurrentSessionId,
  CurrentUser,
} from "../auth/current-user.decorator.js";
import { ACCESS_COOKIE } from "../auth/session-cookies.js";
import type { SessionUser } from "../auth/session-request.js";
import { SessionGuard } from "../auth/session.guard.js";
import type { Target } from "./invite-access.js";
import { InvitesService } from "./invites.service.js";
import { ShareLinksService } from "./share-links.service.js";

const pipes = [StandardSchemaValidationPipe];
const resourceParam = () => Param({ schema: InviteParamsSchema, pipes });
const idParam = () => Param("inviteId", { schema: InviteIdSchema, pipes });
const tokenBody = () => Body({ schema: InviteTokenSchema, pipes });
function target(params: InviteParams): Target {
  return "boardId" in params
    ? { target: "board", targetId: params.boardId }
    : { target: "workspace", targetId: params.workspaceId };
}
const errors = {
  400: "Неверные параметры или тело запроса",
  401: "Требуется активная сессия",
  403: "Нет прав, другая почта или недопустимый источник",
  404: "Цель скрыта, ссылка неизвестна, отключена или другого типа",
  409: "Приглашение принято или пользователь уже участник",
  410: "Приглашение истекло или отозвано",
  415: "Ожидается application/json",
  429: "Превышен лимит запросов",
  503: "Очередь, хранилище доступа или уведомления недоступны",
};
function operation(summary: string, ...extra: (keyof typeof errors)[]) {
  return applyDecorators(
    Header("Cache-Control", "no-store"),
    HttpCode(200),
    ApiOperation({ summary }),
    ...([400, 401, 403, 404, 503, ...extra] as const).map((status) =>
      ApiResponse({
        status,
        description: errors[status],
        standardSchema: InviteErrorSchema,
      }),
    ),
  );
}
function invites() {
  return applyDecorators(
    ApiCookieAuth(ACCESS_COOKIE),
    ApiTags("Приглашения"),
    UseGuards(SessionGuard),
  );
}
abstract class ResourceInvitesController {
  constructor(
    @Inject(InvitesService) private readonly service: InvitesService,
    @Inject(ShareLinksService) private readonly links: ShareLinksService,
  ) {}

  @Post("invites")
  @operation(
    "Пригласить по почте: до 20 адресов, 60 в час с переотправками",
    415,
    429,
  )
  @UseGuards(AuthOriginGuard, AuthJsonGuard)
  @ApiOkResponse({
    standardSchema: InviteResultsSchema,
    description:
      "По одному результату на адрес. invited — принято очередью, доставка не гарантирована; self — свой адрес; duplicate — активное письмо; already_member — уже участник; queue_failed — отказ очереди.",
  })
  create(
    @CurrentUser() user: SessionUser,
    @resourceParam() params: InviteParams,
    @Body({ schema: CreateInvitesSchema, pipes }) body: CreateInvites,
  ) {
    return this.service.create(user, target(params), body);
  }
  @Get("invites")
  @operation("Действующие приглашения: свои или все при праве управления")
  @ApiOkResponse({ standardSchema: InviteListSchema })
  list(
    @CurrentUser() user: SessionUser,
    @resourceParam() params: InviteParams,
  ) {
    return this.service.list(user.id, target(params));
  }
  @Get("share-link")
  @operation("Скопировать общую ссылку (404, если выключена)")
  @ApiOkResponse({ standardSchema: ShareLinkSchema })
  get(@CurrentUser() user: SessionUser, @resourceParam() params: InviteParams) {
    return this.links.manage(user.id, target(params), "get");
  }
  @Put("share-link")
  @operation("Включить ссылку или сменить роль с сохранением URL", 415)
  @UseGuards(AuthOriginGuard, AuthJsonGuard)
  @ApiOkResponse({ standardSchema: ShareLinkSchema })
  put(
    @CurrentUser() user: SessionUser,
    @resourceParam() params: InviteParams,
    @Body({ schema: ShareLinkInputSchema, pipes }) body: ShareLinkInput,
  ) {
    return this.links.manage(user.id, target(params), body.role);
  }
  @Post("share-link/regenerate")
  @operation("Перевыпустить активную ссылку, до 5 раз в минуту", 429)
  @UseGuards(AuthOriginGuard)
  @ApiOkResponse({ standardSchema: ShareLinkSchema })
  regenerate(
    @CurrentUser() user: SessionUser,
    @resourceParam() params: InviteParams,
  ) {
    return this.links.manage(user.id, target(params), "regenerate");
  }
  @Delete("share-link")
  @HttpCode(204)
  @operation("Отключить общую ссылку")
  @UseGuards(AuthOriginGuard)
  @ApiNoContentResponse()
  async disable(
    @CurrentUser() user: SessionUser,
    @resourceParam() params: InviteParams,
  ) {
    await this.links.manage(user.id, target(params), "delete");
  }
}

@Controller("boards/:boardId")
@invites()
@ApiParam({ name: "boardId", schema: { type: "string", format: "uuid" } })
export class BoardInvitesController extends ResourceInvitesController {}

@Controller("workspaces/:workspaceId")
@invites()
@ApiParam({ name: "workspaceId", schema: { type: "string", format: "uuid" } })
export class WorkspaceInvitesController extends ResourceInvitesController {}

@Controller()
@invites()
@UseGuards(AuthOriginGuard)
export class InvitesController {
  constructor(
    @Inject(InvitesService) private readonly service: InvitesService,
    @Inject(ShareLinksService) private readonly links: ShareLinksService,
  ) {}

  @Post("invites/:inviteId/resend")
  @HttpCode(204)
  @operation("Отправить новый токен, не чаще раза в минуту", 409, 410, 429)
  @ApiParam({ name: "inviteId", schema: { type: "string", format: "uuid" } })
  @ApiNoContentResponse()
  resend(@CurrentUser() user: SessionUser, @idParam() id: string) {
    return this.service.change(user.id, id, "resend");
  }
  @Delete("invites/:inviteId")
  @HttpCode(204)
  @operation("Отозвать непринятое приглашение", 409, 410)
  @ApiParam({ name: "inviteId", schema: { type: "string", format: "uuid" } })
  @ApiNoContentResponse()
  revoke(@CurrentUser() user: SessionUser, @idParam() id: string) {
    return this.service.change(user.id, id, "revoke");
  }
  @Post("invites/preview")
  @operation(
    "Предпросмотр письма или ссылки пространства, 30 в минуту вместе с принятием",
    409,
    410,
    415,
    429,
  )
  @UseGuards(AuthJsonGuard)
  @ApiOkResponse({ standardSchema: InvitePreviewSchema })
  preview(@CurrentUser() user: SessionUser, @tokenBody() body: InviteToken) {
    return this.service.preview(user.id, body.token);
  }
  @Post("invites/accept")
  @operation("Вступить по письму или ссылке пространства", 409, 410, 415, 429)
  @UseGuards(AuthJsonGuard)
  @ApiOkResponse({ standardSchema: InviteAcceptedSchema })
  accept(@CurrentUser() user: SessionUser, @tokenBody() body: InviteToken) {
    return this.service.accept(user.id, body.token);
  }
  @Post("share-links/open")
  @operation("Открыть доску по общей ссылке в текущей сессии", 415)
  @UseGuards(AuthJsonGuard)
  @ApiOkResponse({ standardSchema: OpenBoardSchema })
  open(
    @CurrentUser() user: SessionUser,
    @CurrentSessionId() id: bigint,
    @tokenBody() body: InviteToken,
  ) {
    return this.links.open(user.id, id, body.token);
  }
}
