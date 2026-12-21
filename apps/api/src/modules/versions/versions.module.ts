import { Module } from "@nestjs/common";

import { AuthModule } from "../auth/auth.module.js";
import { BoardsModule } from "../boards/boards.module.js";
import { VersionsController } from "./versions.controller.js";
import { VersionsService } from "./versions.service.js";

@Module({
  imports: [AuthModule, BoardsModule],
  controllers: [VersionsController],
  providers: [VersionsService],
})
export class VersionsModule {}
