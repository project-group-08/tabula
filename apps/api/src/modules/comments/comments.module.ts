import { Module } from "@nestjs/common";

import { PrismaModule } from "../../prisma/prisma.module.js";
import { AuthModule } from "../auth/auth.module.js";
import { BoardsModule } from "../boards/boards.module.js";
import { CommentsController } from "./comments.controller.js";
import { CommentsService } from "./comments.service.js";

@Module({
  imports: [PrismaModule, AuthModule, BoardsModule],
  controllers: [CommentsController],
  providers: [CommentsService],
})
export class CommentsModule {}
