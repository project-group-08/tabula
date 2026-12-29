import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import { PrismaModule } from "../../prisma/prisma.module.js";
import { AuthModule } from "../auth/auth.module.js";
import { BoardsModule } from "../boards/boards.module.js";
import { AssetsService } from "./assets.service.js";
import { BoardImageService } from "./board-image.service.js";
import { FileStorage } from "./file-storage.js";
import { FilesController } from "./files.controller.js";
import { FilesService } from "./files.service.js";
import { createFileStorage } from "./s3-file-storage.js";

@Module({
  imports: [PrismaModule, AuthModule, BoardsModule],
  controllers: [FilesController],
  providers: [
    FilesService,
    BoardImageService,
    AssetsService,
    {
      provide: FileStorage,
      useFactory: createFileStorage,
      inject: [ConfigService],
    },
  ],
  exports: [FileStorage, AssetsService],
})
export class FilesModule {}
