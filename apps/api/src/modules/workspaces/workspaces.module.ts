import { Module } from "@nestjs/common";

import { PrismaModule } from "../../prisma/prisma.module.js";
import { AuthModule } from "../auth/auth.module.js";
import { SessionGuard } from "../auth/session.guard.js";
import { BoardsModule } from "../boards/boards.module.js";
import { FilesModule } from "../files/files.module.js";
import { WorkspacesController } from "./workspaces.controller.js";
import { WorkspacesService } from "./workspaces.service.js";

@Module({
  imports: [PrismaModule, AuthModule, BoardsModule, FilesModule],
  controllers: [WorkspacesController],
  providers: [WorkspacesService, SessionGuard],
})
export class WorkspacesModule {}
