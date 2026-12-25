import { Inject, Injectable } from "@nestjs/common";
import type { BoardRole } from "@tabula/contracts/common";

import { BoardEventsService } from "../events/board-events.service.js";
import { BoardRoomsService } from "../sync/board-rooms.service.js";

@Injectable()
export class BoardAccessNotifier {
  constructor(
    @Inject(BoardEventsService) private readonly events: BoardEventsService,
    @Inject(BoardRoomsService) private readonly rooms: BoardRoomsService,
  ) {}

  async accessChanged(boardId: string, userId: number, role: BoardRole | null) {
    await this.events.notifyAccessChanged(boardId, userId, role);
    if (role === null) {
      await this.rooms.disconnectUser(boardId, userId);
    }
  }

  async boardDeleted(boardId: string) {
    this.events.notifyBoardDeleted(boardId);
    await this.rooms.disconnectAll(boardId, "Доску удалили");
  }
}
