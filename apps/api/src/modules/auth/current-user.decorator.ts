import { createParamDecorator, type ExecutionContext } from "@nestjs/common";

import type { SessionRequest } from "./session-request.js";

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext) => {
    const request = context.switchToHttp().getRequest<SessionRequest>();
    return request.user;
  },
);

export const CurrentSessionId = createParamDecorator(
  (_: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<SessionRequest>().sessionId,
);
