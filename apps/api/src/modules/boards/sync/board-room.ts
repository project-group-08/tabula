import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";

import type {
  StoredBoardDocument,
  VersionEditor,
} from "./board-document.store.js";
import { boardChannel } from "./sync-socket.js";

export type UnsavedUpdate = {
  update: Uint8Array;
  origin: unknown;
};

export class BoardRoom {
  readonly channel: string;
  readonly pendingRoom: string;
  readonly document = new Y.Doc();
  readonly awareness: Awareness;

  journalLength: number;
  lastVersionAt: number;
  documentBytes: number;
  closed = false;

  readonly unsaved: UnsavedUpdate[] = [];

  private readonly socketByClientId = new Map<number, string>();
  private readonly socketIds = new Set<string>();
  private readonly editsByUser = new Map<number, number>();
  private queue: Promise<void> = Promise.resolve();

  constructor(
    readonly boardId: string,
    stored: StoredBoardDocument,
    private readonly onFailure: (error: unknown) => void,
  ) {
    this.channel = boardChannel(boardId);
    this.pendingRoom = `${this.channel}:pending`;
    if (stored.state) {
      Y.applyUpdate(this.document, stored.state);
    }
    this.awareness = new Awareness(this.document);
    this.awareness.setLocalState(null);
    this.journalLength = stored.journalLength;
    this.documentBytes = stored.state?.byteLength ?? 0;
    this.lastVersionAt = stored.lastVersionAt?.getTime() ?? 0;
  }

  get empty() {
    return this.socketIds.size === 0;
  }

  admit(socketId: string, clientId: number) {
    const owner = this.socketByClientId.get(clientId);
    if (owner !== undefined && owner !== socketId) {
      return false;
    }
    this.socketByClientId.set(clientId, socketId);
    this.socketIds.add(socketId);
    return true;
  }

  release(socketId: string, clientId: number | undefined) {
    this.socketIds.delete(socketId);
    if (
      clientId === undefined ||
      this.socketByClientId.get(clientId) !== socketId
    ) {
      return false;
    }
    this.socketByClientId.delete(clientId);
    return true;
  }

  hasClient(clientId: number) {
    return this.socketByClientId.has(clientId);
  }

  recordEdit(userId: number, edits = 1) {
    this.editsByUser.set(userId, (this.editsByUser.get(userId) ?? 0) + edits);
  }

  get hasEditsSinceVersion() {
    return this.editsByUser.size > 0;
  }

  takeEdits(): VersionEditor[] {
    const editors = [...this.editsByUser]
      .map(([userId, edits]) => ({ userId, edits }))
      .sort((a, b) => b.edits - a.edits);
    this.editsByUser.clear();
    return editors;
  }

  returnEdits(editors: readonly VersionEditor[]) {
    for (const { userId, edits } of editors) {
      this.recordEdit(userId, edits);
    }
  }

  enqueue(task: () => Promise<void>) {
    this.queue = this.queue
      .then(() => (this.closed ? undefined : task()))
      .catch((error: unknown) => this.onFailure(error));
    return this.queue;
  }

  destroy() {
    if (this.closed) return;
    this.closed = true;
    this.awareness.destroy();
    this.document.destroy();
  }
}
