import { Module } from "@nestjs/common";

import { PrismaModule } from "../../prisma/prisma.module.js";
import { AuthModule } from "../auth/auth.module.js";
import { BoardsModule } from "../boards/boards.module.js";
import { FilesModule } from "../files/files.module.js";
import { AvatarController } from "./avatar.controller.js";
import { AvatarService } from "./avatar.service.js";
import { UsersController } from "./users.controller.js";
import { UsersService } from "./users.service.js";

@Module({
  imports: [AuthModule, PrismaModule, BoardsModule, FilesModule],
  controllers: [UsersController, AvatarController],
  providers: [UsersService, AvatarService],
})
export class UsersModule {}
