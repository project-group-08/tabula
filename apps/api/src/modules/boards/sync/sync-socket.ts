import type {
  BoardClientToServerEvents,
  BoardServerToClientEvents,
} from "@tabula/contracts/ws";
import type { Server, Socket } from "socket.io";

import type { SocketUserData } from "../../auth/socket-auth.js";
import type { VersionEditor } from "./board-document.store.js";

export type BoardServerSideEvents = {
  "board:update": (boardId: string, update: Uint8Array) => void;
  "board:awareness": (boardId: string, update: Uint8Array) => void;
  "board:edits": (
    boardId: string,
    editors: VersionEditor[],
    recipient: string | null,
  ) => void;
};

export type BoardSocket = Socket<
  BoardClientToServerEvents,
  BoardServerToClientEvents,
  BoardServerSideEvents,
  SocketUserData
>;

export type BoardServer = Server<
  BoardClientToServerEvents,
  BoardServerToClientEvents,
  BoardServerSideEvents,
  SocketUserData
>;

export function boardChannel(boardId: string) {
  return `board:${boardId}`;
}
