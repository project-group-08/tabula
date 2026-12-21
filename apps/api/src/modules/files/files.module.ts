import { Module } from "@nestjs/common";

import { PrismaModule } from "../../prisma/prisma.module.js";
import { AuthModule } from "../auth/auth.module.js";
import { BoardsModule } from "../boards/boards.module.js";
import { AssetsService } from "./assets.service.js";
import { FileStorage, LocalFileStorage } from "./file-storage.js";
import { FilesController } from "./files.controller.js";
import { FilesService } from "./files.service.js";

@Module({
  imports: [PrismaModule, AuthModule, BoardsModule],
  controllers: [FilesController],
  providers: [
    FilesService,
    AssetsService,
    { provide: FileStorage, useClass: LocalFileStorage },
  ],
  exports: [FileStorage, AssetsService],
})
export class FilesModule {}
