import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";

import { HealthController } from "./common/health.controller.js";
import { AuthModule } from "./modules/auth/auth.module.js";
import { BoardsModule } from "./modules/boards/boards.module.js";
import { ProfileModule } from "./modules/profile/profile.module.js";
import { WorkspacesModule } from "./modules/workspaces/workspaces.module.js";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    AuthModule,
    ProfileModule,
    WorkspacesModule,
    BoardsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
