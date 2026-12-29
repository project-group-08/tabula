import { Module } from "@nestjs/common";

import { PrismaModule } from "../../prisma/prisma.module.js";
import { AuthModule } from "../auth/auth.module.js";
import { BoardsModule } from "../boards/boards.module.js";
import { AssetsModule } from "./assets.module.js";
import { FilesController } from "./files.controller.js";
import { FilesService } from "./files.service.js";

@Module({
  imports: [PrismaModule, AuthModule, BoardsModule, AssetsModule],
  controllers: [FilesController],
  providers: [FilesService],
  exports: [AssetsModule],
})
export class FilesModule {}
