import {
  AccessChangedSchema,
  BOARD_EVENTS_NAMESPACE,
  BoardMetaChangedSchema,
  BoardSubscriptionSchema,
  BoardVersionCreatedSchema,
  BoardVersionRestoredSchema,
  CommentChangedSchema,
  CommentDeletedSchema,
  type AccessChanged,
  type BoardEventsClientToServerEvents,
  type BoardEventsServerToClientEvents,
  type BoardMetaChanged,
  type BoardVersionCreated,
  type BoardVersionRestored,
  type CommentChanged,
  type CommentDeleted,
} from "@tabula/contracts/ws";
import { io, type Socket } from "socket.io-client";
import type { z } from "zod";

import { AuthRequestError, refreshSession } from "./auth";

type EventsSocket = Socket<
  BoardEventsServerToClientEvents,
  BoardEventsClientToServerEvents
>;

export type BoardEventHandlers = {
  onAccessChanged?: (message: AccessChanged) => void;
  onMetaChanged?: (message: BoardMetaChanged) => void;
  onVersionCreated?: (message: BoardVersionCreated) => void;
  onVersionRestored?: (message: BoardVersionRestored) => void;
  onCommentChanged?: (message: CommentChanged) => void;
  onCommentDeleted?: (message: CommentDeleted) => void;
  onSubscribeDenied?: (error: string) => void;
  onSubscribed?: () => void;
};

type Subscription = {
  boardId: string;
  handlers: BoardEventHandlers;
};

const REFRESH_RETRY_MS = 5000;

let socket: EventsSocket | undefined;
const subscriptions = new Set<Subscription>();

function subscribedTo(boardId: string) {
  return [...subscriptions].filter((entry) => entry.boardId === boardId);
}

function join(events: EventsSocket, boardId: string) {
  events.emit("board:subscribe", { boardId }, (result) => {
    for (const entry of subscribedTo(boardId)) {
      if (result.ok) {
        entry.handlers.onSubscribed?.();
      } else {
        entry.handlers.onSubscribeDenied?.(result.error);
      }
    }
  });
}

function dispatch<T extends { boardId: string }>(
  schema: z.ZodType<T>,
  pick: (handlers: BoardEventHandlers) => ((message: T) => void) | undefined,
) {
  return (raw: unknown) => {
    const message = schema.safeParse(raw);
    if (!message.success) return;
    for (const entry of subscribedTo(message.data.boardId)) {
      pick(entry.handlers)?.(message.data);
    }
  };
}

function eventsSocket() {
  if (socket) return socket;
  const events: EventsSocket = io(BOARD_EVENTS_NAMESPACE, {
    autoConnect: false,
  });
  let refreshed = false;
  const refreshAndReconnect = () => {
    if (refreshed || subscriptions.size === 0) return;
    refreshed = true;
    refreshSession().then(
      () => subscriptions.size > 0 && events.connect(),
      (error: unknown) => {
        if (error instanceof AuthRequestError && error.status === 401) return;
        window.setTimeout(() => {
          refreshed = false;
          if (subscriptions.size > 0) events.connect();
        }, REFRESH_RETRY_MS);
      },
    );
  };

  events.on("connect", () => {
    refreshed = false;
    for (const boardId of new Set([...subscriptions].map((s) => s.boardId))) {
      join(events, boardId);
    }
  });
  events.on("connect_error", () => {
    if (!events.active) refreshAndReconnect();
  });
  events.on("disconnect", (reason) => {
    if (reason === "io server disconnect") refreshAndReconnect();
  });
  events.on(
    "board:resumed",
    dispatch(BoardSubscriptionSchema, (h) => h.onSubscribed),
  );
  events.on(
    "access:changed",
    dispatch(AccessChangedSchema, (h) => h.onAccessChanged),
  );
  events.on(
    "board:meta-changed",
    dispatch(BoardMetaChangedSchema, (h) => h.onMetaChanged),
  );
  events.on(
    "board:version-created",
    dispatch(BoardVersionCreatedSchema, (h) => h.onVersionCreated),
  );
  events.on(
    "board:version-restored",
    dispatch(BoardVersionRestoredSchema, (h) => h.onVersionRestored),
  );
  events.on(
    "comment:changed",
    dispatch(CommentChangedSchema, (h) => h.onCommentChanged),
  );
  events.on(
    "comment:deleted",
    dispatch(CommentDeletedSchema, (h) => h.onCommentDeleted),
  );
  socket = events;
  return events;
}

export function subscribeBoardEvents(
  boardId: string,
  handlers: BoardEventHandlers,
) {
  const events = eventsSocket();
  const current = subscribedTo(boardId);
  const first = current.length === 0;
  const entry = { boardId, handlers };
  subscriptions.add(entry);
  if (!events.connected) {
    events.connect();
  } else if (first) {
    join(events, boardId);
  }

  return () => {
    subscriptions.delete(entry);
    if (subscribedTo(boardId).length > 0) return;
    if (events.connected) events.emit("board:unsubscribe", { boardId });
    if (subscriptions.size === 0) events.disconnect();
  };
}
