import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import { PrismaModule } from "../../prisma/prisma.module.js";
import { AssetsService } from "./assets.service.js";
import { FileStorage } from "./file-storage.js";
import { createFileStorage } from "./s3-file-storage.js";

@Module({
  imports: [PrismaModule],
  providers: [
    AssetsService,
    {
      provide: FileStorage,
      useFactory: createFileStorage,
      inject: [ConfigService],
    },
  ],
  exports: [FileStorage, AssetsService],
})
export class AssetsModule {}
