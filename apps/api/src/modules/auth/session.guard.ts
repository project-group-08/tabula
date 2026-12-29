import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";

import { ACCESS_COOKIE, readSessionCookie } from "./session-cookies.js";
import type { SessionRequest } from "./session-request.js";
import { SessionService } from "./session.service.js";

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly sessions: SessionService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<SessionRequest>();
    const accessToken = readSessionCookie(
      request.headers.cookie,
      ACCESS_COOKIE,
    );

    const session = await this.sessions.requireSession(accessToken);
    request.user = session.user;
    request.sessionId = session.id;
    return true;
  }
}
