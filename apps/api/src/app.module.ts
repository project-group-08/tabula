import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";

import { HealthController } from "./common/health.controller.js";
import { AuthModule } from "./modules/auth/auth.module.js";
import { BoardsModule } from "./modules/boards/boards.module.js";
import { CommentsModule } from "./modules/comments/comments.module.js";
import { FilesModule } from "./modules/files/files.module.js";
import { InvitesModule } from "./modules/invites/invites.module.js";
import { UsersModule } from "./modules/users/users.module.js";
import { VersionsModule } from "./modules/versions/versions.module.js";
import { WorkspacesModule } from "./modules/workspaces/workspaces.module.js";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    AuthModule,
    UsersModule,
    WorkspacesModule,
    BoardsModule,
    CommentsModule,
    FilesModule,
    InvitesModule,
    VersionsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
