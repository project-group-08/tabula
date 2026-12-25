import { z } from "zod";

import { BoardIdSchema } from "../common/ids.js";
import { BoardRoleSchema } from "../common/role.js";

// Протокол клиента Apeiro (ADR-0018): имена событий задаёт движок, поэтому они
// начинаются с apeiro:, а не с board:.

// Socket.IO отдаёт двоичные данные в Node как Buffer, в браузере как ArrayBuffer.
// z.custom, а не z.instanceof: Buffer и апдейты Yjs лежат на ArrayBufferLike.
export const SocketBinarySchema = z.union([
  z.custom<Uint8Array>((value) => value instanceof Uint8Array),
  z.instanceof(ArrayBuffer),
]);

export type SocketBinary = z.infer<typeof SocketBinarySchema>;

export const BoardSyncRequestSchema = z.object({
  // В Apeiro это id комнаты; у нас одна комната на доску.
  roomId: BoardIdSchema,
  // clientID документа Yjs: целое без знака в 32 битах.
  clientId: z.int().min(0).max(0xffff_ffff),
  update: SocketBinarySchema,
});

export type BoardSyncRequest = z.infer<typeof BoardSyncRequestSchema>;

export const BoardSyncReplySchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    update: SocketBinarySchema,
    awareness: SocketBinarySchema,
  }),
  z.object({
    ok: z.literal(false),
    error: z.string(),
  }),
]);

export type BoardSyncReply = z.infer<typeof BoardSyncReplySchema>;

// Apeiro хранит присутствие участника в полях `apeiro:<имя доски>` состояния Awareness:
// пользователь, курсор, видимая часть доски (по ней за участником следуют другие),
// выделение и порядок его захвата. Сервер подменяет в них только пользователя.
export const BOARD_PRESENCE_FIELD_PREFIX = "apeiro:";

// Кто стоит за записью присутствия. Поля подставляет сервер из сессии (ADR-0018): то, что
// прислал клиент, он затирает, поэтому выдать себя за другого нельзя.
export const BoardPresenceUserSchema = z.object({
  // Apeiro ждёт id строкой.
  id: z.string(),
  name: z.string(),
  color: z.string(),
  role: BoardRoleSchema,
});

export type BoardPresenceUser = z.infer<typeof BoardPresenceUserSchema>;

// Цвета участников: различимы между собой и читаются с белой подписью. Цвет постоянный
// для человека: им сервер подписывает курсор, а веб красит аватары, например в истории.
export const PRESENCE_COLORS = [
  "#2563eb",
  "#dc2626",
  "#16a34a",
  "#9333ea",
  "#ea580c",
  "#0891b2",
  "#db2777",
  "#4f46e5",
  "#65a30d",
  "#b45309",
  "#0d9488",
  "#7c3aed",
] as const;

export function presenceColor(userId: number): string {
  return PRESENCE_COLORS[userId % PRESENCE_COLORS.length] ?? PRESENCE_COLORS[0];
}

export interface BoardClientToServerEvents {
  "apeiro:sync": (
    request: BoardSyncRequest,
    reply: (snapshot: BoardSyncReply) => void,
  ) => void;
  "apeiro:update": (update: SocketBinary) => void;
  "apeiro:awareness": (update: SocketBinary) => void;
}

export interface BoardServerToClientEvents {
  "apeiro:update": (update: SocketBinary) => void;
  "apeiro:awareness": (update: SocketBinary) => void;
  // Клиент Apeiro считает ошибку окончательной: отключается и ждёт, что приложение войдёт заново.
  "apeiro:error": (message: string) => void;
}
