import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  createParamDecorator,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { BoardIdSchema, type BoardRole } from "@tabula/contracts/common";

import { toUserSummary } from "../../../common/user-summary.js";
import type { SessionRequest } from "../../auth/session-request.js";
import { type BoardAccess, BoardsService } from "../boards.service.js";

type BoardRequest = Partial<SessionRequest> & {
  params: Record<string, string | undefined>;
  boardAccess?: BoardAccess;
};

export const BoardRoles = Reflector.createDecorator<readonly BoardRole[]>();

@Injectable()
export class BoardAccessGuard implements CanActivate {
  constructor(
    @Inject(BoardsService) private readonly boards: BoardsService,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<true> {
    const request = context.switchToHttp().getRequest<BoardRequest>();
    const { user } = request;
    if (!user) {
      throw new Error("BoardAccessGuard работает только после SessionGuard");
    }
    const boardId = BoardIdSchema.safeParse(request.params.boardId);
    if (!boardId.success) {
      throw new NotFoundException("Доска не найдена");
    }

    const access = await this.boards.getAccess(
      toUserSummary(user),
      boardId.data,
      request.sessionId?.toString(),
    );
    const roles = this.reflector.get(BoardRoles, context.getHandler());
    if (roles && !roles.includes(access.role)) {
      throw new ForbiddenException("Недостаточно прав на доске");
    }

    request.boardAccess = access;
    return true;
  }
}

export const CurrentBoard = createParamDecorator(
  (_: unknown, context: ExecutionContext): BoardAccess => {
    const { boardAccess } = context.switchToHttp().getRequest<BoardRequest>();
    if (!boardAccess) {
      throw new Error("CurrentBoard работает только вместе с BoardAccessGuard");
    }
    return boardAccess;
  },
);
