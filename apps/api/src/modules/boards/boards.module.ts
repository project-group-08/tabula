import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import { PrismaModule } from "../../prisma/prisma.module.js";
import { AuthModule } from "../auth/auth.module.js";
import { AssetsModule } from "../files/assets.module.js";
import { BoardAccessGuard } from "./access/board-access.guard.js";
import { BoardAccessNotifier } from "./access/board-access.notifier.js";
import {
  BoardAccessPolicy,
  WorkspaceBoardAccessPolicy,
} from "./access/board-access.policy.js";
import { BoardsController } from "./boards.controller.js";
import { BoardsService } from "./boards.service.js";
import { BoardEventsGateway } from "./events/board-events.gateway.js";
import { BoardEventsService } from "./events/board-events.service.js";
import {
  BOARD_REDIS,
  BoardCluster,
  connectBoardRedis,
} from "./sync/board-cluster.js";
import {
  BoardDocumentStore,
  PrismaBoardDocumentStore,
} from "./sync/board-document.store.js";
import { BoardRoomsService } from "./sync/board-rooms.service.js";
import { BoardSyncGateway } from "./sync/board-sync.gateway.js";

@Module({
  imports: [PrismaModule, AuthModule, AssetsModule],
  controllers: [BoardsController],
  providers: [
    BoardsService,
    BoardAccessGuard,
    {
      provide: BoardAccessPolicy,
      useClass: WorkspaceBoardAccessPolicy,
    },
    {
      provide: BOARD_REDIS,
      inject: [ConfigService],
      useFactory: connectBoardRedis,
    },
    BoardCluster,
    BoardSyncGateway,
    BoardRoomsService,
    {
      provide: BoardDocumentStore,
      useClass: PrismaBoardDocumentStore,
    },
    BoardEventsGateway,
    BoardEventsService,
    BoardAccessNotifier,
  ],
  exports: [
    BoardsService,
    BoardAccessGuard,
    BoardRoomsService,
    BoardDocumentStore,
    BoardEventsService,
    BoardAccessNotifier,
  ],
})
export class BoardsModule {}
