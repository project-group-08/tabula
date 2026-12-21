import type { BoardSyncReply } from "@tabula/contracts/ws";
import { type Socket, io } from "socket.io-client";
import * as Y from "yjs";

import { appOrigin, boardId, sessionCookie } from "./board-app.js";

const sockets: Socket[] = [];

export function closeSockets() {
  for (const socket of sockets.splice(0)) {
    socket.disconnect();
  }
}

export function openSocket(
  server: string,
  {
    cookie,
    origin = appOrigin,
    namespace = "",
  }: { cookie?: string; origin?: string; namespace?: string } = {},
) {
  const socket = io(`${server}${namespace}`, {
    transports: ["websocket"],
    forceNew: true,
    reconnection: false,
    extraHeaders: { origin, ...(cookie ? { cookie } : {}) },
  });
  sockets.push(socket);
  return socket;
}

export async function connectSocket(
  server: string,
  cookie = sessionCookie,
  namespace = "",
) {
  const socket = openSocket(server, { cookie, namespace });
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("connect_error", reject);
  });
  return socket;
}

export function sync(socket: Socket, document: Y.Doc, roomId = boardId) {
  return socket.timeout(2000).emitWithAck("apeiro:sync", {
    roomId,
    clientId: document.clientID,
    update: Y.encodeStateAsUpdate(document),
  }) as Promise<BoardSyncReply>;
}

// Входит на доску так же, как клиент Apeiro: синхронизация, затем свои апдейты в сокет.
export async function joinBoard(
  server: string,
  cookie = sessionCookie,
  roomId = boardId,
) {
  const socket = await connectSocket(server, cookie);
  const document = new Y.Doc();
  socket.on("apeiro:update", (update: Uint8Array) => {
    Y.applyUpdate(document, new Uint8Array(update), "remote");
  });
  const reply = await sync(socket, document, roomId);
  if (!reply.ok) {
    throw new Error(reply.error);
  }
  Y.applyUpdate(document, new Uint8Array(reply.update), "remote");
  document.on("update", (update: Uint8Array, origin: unknown) => {
    if (origin !== "remote") {
      socket.emit("apeiro:update", update);
    }
  });
  return { socket, document };
}

export function next<T>(socket: Socket, event: string) {
  return new Promise<T>((resolve) => socket.once(event, resolve));
}

export async function silence(
  socket: Socket,
  event: string,
  ms = 200,
  after?: Promise<unknown>,
) {
  let heard = false;
  const listen = () => {
    heard = true;
  };
  socket.on(event, listen);
  try {
    await after;
    await new Promise((resolve) => setTimeout(resolve, ms));
  } finally {
    socket.off(event, listen);
  }
  return !heard;
}
