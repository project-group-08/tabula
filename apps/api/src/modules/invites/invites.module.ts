import { Module } from "@nestjs/common";

import { PrismaModule } from "../../prisma/prisma.module.js";
import { AuthModule } from "../auth/auth.module.js";
import { BoardsModule } from "../boards/boards.module.js";
import { InviteAccess } from "./invite-access.js";
import {
  BoardInvitesController,
  WorkspaceInvitesController,
  InvitesController,
} from "./invites.controller.js";
import { InvitesService } from "./invites.service.js";
import { ShareLinksService } from "./share-links.service.js";
import { ShareSecret } from "./share-secret.js";

@Module({
  imports: [PrismaModule, AuthModule, BoardsModule],
  controllers: [
    BoardInvitesController,
    WorkspaceInvitesController,
    InvitesController,
  ],
  providers: [InviteAccess, InvitesService, ShareLinksService, ShareSecret],
})
export class InvitesModule {}
