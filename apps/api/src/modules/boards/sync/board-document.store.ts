import { Inject, Injectable } from "@nestjs/common";
import { compactUpdates } from "@tabula/board-doc";
import * as Y from "yjs";

import { Prisma } from "../../../generated/prisma/client.js";
import { PrismaService } from "../../../prisma/prisma.service.js";

export type StoredBoardDocument = {
  exists: boolean;
  state: Uint8Array | null;
  journalLength: number;
  lastVersionAt: Date | null;
};

type StoredUser = {
  id: number;
  username: string | null;
};

export type StoredVersion = {
  id: string;
  createdAt: Date;
  author: StoredUser | null;
};

export type StoredVersionWithEditors = StoredVersion & {
  editors: StoredUser[];
};

export type StoredVersionSnapshot = StoredVersion & { snapshot: Uint8Array };

export type VersionEditor = {
  userId: number;
  edits: number;
};

export abstract class BoardDocumentStore {
  abstract load(boardId: string): Promise<StoredBoardDocument>;
  abstract appendUpdate(
    boardId: string,
    update: Uint8Array,
    tx?: Prisma.TransactionClient,
  ): Promise<void>;
  abstract compactJournal(boardId: string): Promise<void>;

  abstract saveVersion(
    boardId: string,
    snapshot: Uint8Array,
    editors: readonly VersionEditor[],
    notAfter?: Date,
    transaction?: Prisma.TransactionClient,
  ): Promise<boolean>;

  abstract listVersions(
    boardId: string,
    cursor: string | undefined,
    limit: number,
  ): Promise<StoredVersionWithEditors[]>;
  abstract loadVersion(
    boardId: string,
    versionId: string,
  ): Promise<StoredVersionSnapshot | null>;
}

const authorSelect = {
  select: {
    id: true,
    username: true,
  },
} as const;

@Injectable()
export class PrismaBoardDocumentStore extends BoardDocumentStore {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {
    super();
  }

  async load(boardId: string): Promise<StoredBoardDocument> {
    const [board, updates, version] = await this.prisma.$transaction(
      (tx) =>
        Promise.all([
          tx.board.findUnique({
            where: { id: boardId },
            select: { snapshot: true },
          }),
          tx.boardUpdate.findMany({
            where: { board_id: boardId },
            orderBy: { id: "asc" },
            select: { data: true },
          }),
          tx.boardVersion.findFirst({
            where: { board_id: boardId },
            orderBy: { created_at: "desc" },
            select: { created_at: true },
          }),
        ]),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    const parts = [board?.snapshot, ...updates.map(({ data }) => data)].filter(
      (part): part is Uint8Array<ArrayBuffer> => part != null,
    );

    return {
      exists: board !== null,
      state: parts.length > 0 ? Y.mergeUpdates(parts) : null,
      journalLength: updates.length,
      lastVersionAt: version?.created_at ?? null,
    };
  }

  async appendUpdate(
    boardId: string,
    update: Uint8Array,
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? this.prisma;
    const create = client.boardUpdate.create({
      data: { board_id: boardId, data: new Uint8Array(update) },
    });
    const touch = client.board.updateMany({
      where: { id: boardId },
      data: { updated_at: new Date() },
    });
    if (tx) await Promise.all([create, touch]);
    else await this.prisma.$transaction([create, touch]);
  }

  async compactJournal(boardId: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM boards WHERE id = ${boardId}::uuid FOR UPDATE`;
      const [board, updates] = await Promise.all([
        tx.board.findUnique({
          where: { id: boardId },
          select: { snapshot: true, updated_at: true },
        }),
        tx.boardUpdate.findMany({
          where: { board_id: boardId },
          orderBy: { id: "asc" },
          select: { id: true, data: true },
        }),
      ]);
      const last = updates.at(-1);
      if (!board || !last) {
        return;
      }

      const snapshot = new Uint8Array(
        compactUpdates([
          ...(board.snapshot ? [board.snapshot] : []),
          ...updates.map(({ data }) => data),
        ]),
      );
      await tx.board.update({
        where: { id: boardId },
        data: { snapshot, updated_at: board.updated_at },
      });
      await tx.boardUpdate.deleteMany({
        where: { board_id: boardId, id: { lte: last.id } },
      });
    });
  }

  async saveVersion(
    boardId: string,
    snapshot: Uint8Array,
    editors: readonly VersionEditor[],
    notAfter?: Date,
    transaction?: Prisma.TransactionClient,
  ) {
    const save = async (tx: Prisma.TransactionClient) => {
      if (notAfter) {
        await tx.$queryRaw`SELECT id FROM boards WHERE id = ${boardId}::uuid FOR UPDATE`;
        const newer = await tx.boardVersion.findFirst({
          where: {
            board_id: boardId,
            created_at: { gt: notAfter },
          },
          select: { id: true },
        });
        if (newer) {
          return false;
        }
      }
      await tx.boardVersion.create({
        data: {
          board_id: boardId,
          snapshot: new Uint8Array(snapshot),
          author_id: editors[0]?.userId ?? null,
          editors: {
            create: editors.map(({ userId, edits }) => ({
              user_id: userId,
              edits,
            })),
          },
        },
      });
      return true;
    };
    return transaction ? save(transaction) : this.prisma.$transaction(save);
  }

  async listVersions(
    boardId: string,
    cursor: string | undefined,
    limit: number,
  ) {
    const versions = await this.prisma.boardVersion.findMany({
      where: { board_id: boardId },
      orderBy: [{ created_at: "desc" }, { id: "desc" }],
      take: limit,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        created_at: true,
        author: authorSelect,
        editors: {
          orderBy: [{ edits: "desc" }, { user_id: "asc" }],
          select: { user: authorSelect },
        },
      },
    });
    return versions.map((version) => ({
      id: version.id,
      createdAt: version.created_at,
      author: version.author,
      editors: version.editors.map(({ user }) => user),
    }));
  }

  async loadVersion(boardId: string, versionId: string) {
    const version = await this.prisma.boardVersion.findFirst({
      where: { id: versionId, board_id: boardId },
      select: {
        id: true,
        created_at: true,
        snapshot: true,
        author: authorSelect,
      },
    });
    return version
      ? {
          id: version.id,
          createdAt: version.created_at,
          author: version.author,
          snapshot: version.snapshot,
        }
      : null;
  }
}
