import { Inject, Logger } from "@nestjs/common";
import {
  type OnGatewayConnection,
  type OnGatewayInit,
  WebSocketGateway,
} from "@nestjs/websockets";
import { BOARD_DOCUMENT_MAX_BYTES } from "@tabula/contracts/common";

import { SocketAuthenticator } from "../../auth/socket-auth.js";
import { BoardsService } from "../boards.service.js";
import { BoardCluster } from "./board-cluster.js";
import { BoardConnection } from "./board-connection.js";
import { BoardRoomsService } from "./board-rooms.service.js";
import type { BoardServer, BoardSocket } from "./sync-socket.js";

const PACKET_OVERHEAD = 64 * 1024;

@WebSocketGateway({
  serveClient: false,
  maxHttpBufferSize: BOARD_DOCUMENT_MAX_BYTES + PACKET_OVERHEAD,
})
export class BoardSyncGateway implements OnGatewayInit, OnGatewayConnection {
  private readonly logger = new Logger(BoardSyncGateway.name);

  constructor(
    @Inject(SocketAuthenticator) private readonly auth: SocketAuthenticator,
    @Inject(BoardsService) private readonly boards: BoardsService,
    @Inject(BoardRoomsService) private readonly rooms: BoardRoomsService,
    @Inject(BoardCluster) private readonly cluster: BoardCluster,
  ) {}

  afterInit(server: BoardServer) {
    this.cluster.attach(server);
    this.rooms.attach(server);
    server.use(this.auth.middleware());
  }

  handleConnection(socket: BoardSocket) {
    this.auth.watch(socket, () => {
      socket.emit("apeiro:error", "Сессия истекла");
    });
    new BoardConnection(socket, this.boards, this.rooms, this.logger).listen();
  }
}
