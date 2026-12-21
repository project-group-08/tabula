import { Module } from "@nestjs/common";
import { ThrottlerModule } from "@nestjs/throttler";

import { PrismaModule } from "../../prisma/prisma.module.js";
import { AuthEmailQueue } from "./auth-email.queue.js";
import { AuthController } from "./auth.controller.js";
import { AuthService } from "./auth.service.js";
import { SessionLinks } from "./session-links.js";
import { SessionGuard } from "./session.guard.js";
import { SessionService } from "./session.service.js";
import { SocketAuthenticator } from "./socket-auth.js";

@Module({
  imports: [PrismaModule, ThrottlerModule.forRoot([{ ttl: 60_000, limit: 5 }])],
  controllers: [AuthController],
  providers: [
    AuthService,
    SessionService,
    SessionLinks,
    AuthEmailQueue,
    SessionGuard,
    SocketAuthenticator,
  ],
  exports: [
    SessionGuard,
    SessionService,
    SocketAuthenticator,
    SessionLinks,
    AuthEmailQueue,
  ],
})
export class AuthModule {}
