import "reflect-metadata";
import { Test } from "@nestjs/testing";
import { expect, it, vi } from "vitest";

import { Prisma } from "../src/generated/prisma/client.js";
import { PrismaBoardDocumentStore } from "../src/modules/boards/sync/board-document.store.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

it("читает снимок, журнал и последнюю версию в одной транзакции", async () => {
  const versionCreatedAt = new Date("2026-12-01T10:00:00Z");
  const outside = vi.fn<() => never>(() => {
    throw new Error("чтение вне транзакции");
  });
  const tx = {
    board: {
      findUnique: vi
        .fn<() => Promise<{ snapshot: null }>>()
        .mockResolvedValue({ snapshot: null }),
    },
    boardUpdate: {
      findMany: vi.fn<() => Promise<never[]>>().mockResolvedValue([]),
    },
    boardVersion: {
      findFirst: vi
        .fn<() => Promise<{ created_at: Date }>>()
        .mockResolvedValue({ created_at: versionCreatedAt }),
    },
  };
  const transaction = vi.fn<
    (
      run: (client: typeof tx) => Promise<unknown>,
      options: unknown,
    ) => Promise<unknown>
  >((run) => run(tx));
  const module = await Test.createTestingModule({
    providers: [
      PrismaBoardDocumentStore,
      {
        provide: PrismaService,
        useValue: {
          board: { findUnique: outside },
          boardUpdate: { findMany: outside },
          boardVersion: { findFirst: outside },
          $transaction: transaction,
        },
      },
    ],
  }).compile();

  await expect(
    module.get(PrismaBoardDocumentStore).load("board"),
  ).resolves.toEqual({
    exists: true,
    state: null,
    journalLength: 0,
    lastVersionAt: versionCreatedAt,
  });
  expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
    isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
  });
  expect(tx.boardUpdate.findMany).toHaveBeenCalledTimes(1);
  await module.close();
});

it("отмечает время изменения доски вместе с записью правки, а склейка его не трогает", async () => {
  const updatedAt = new Date("2026-12-01T10:00:00Z");
  const tx = {
    $queryRaw: vi.fn<() => Promise<unknown[]>>().mockResolvedValue([]),
    board: {
      findUnique: vi
        .fn<() => Promise<{ snapshot: null; updated_at: Date }>>()
        .mockResolvedValue({ snapshot: null, updated_at: updatedAt }),
      update: vi
        .fn<(query: unknown) => Promise<unknown>>()
        .mockResolvedValue({}),
    },
    boardUpdate: {
      findMany: vi
        .fn<() => Promise<{ id: bigint; data: Uint8Array }[]>>()
        .mockResolvedValue([{ id: 1n, data: new Uint8Array([0, 0]) }]),
      deleteMany: vi.fn<() => Promise<unknown>>().mockResolvedValue({}),
    },
  };
  const create = vi.fn<(query: unknown) => string>().mockReturnValue("create");
  const touch = vi.fn<(query: unknown) => string>().mockReturnValue("touch");
  const transaction = vi.fn<(run: unknown) => Promise<unknown>>((run) =>
    Array.isArray(run)
      ? Promise.resolve(run)
      : (run as (client: typeof tx) => Promise<unknown>)(tx),
  );
  const module = await Test.createTestingModule({
    providers: [
      PrismaBoardDocumentStore,
      {
        provide: PrismaService,
        useValue: {
          boardUpdate: { create },
          board: { updateMany: touch },
          $transaction: transaction,
        },
      },
    ],
  }).compile();
  const store = module.get(PrismaBoardDocumentStore);

  await store.appendUpdate("board", new Uint8Array([1]));
  await store.compactJournal("board");

  expect(transaction).toHaveBeenCalledWith(["create", "touch"]);
  expect(touch).toHaveBeenCalledWith({
    where: { id: "board" },
    data: { updated_at: expect.any(Date) },
  });
  expect(tx.board.update).toHaveBeenCalledWith({
    where: { id: "board" },
    data: { snapshot: expect.any(Uint8Array), updated_at: updatedAt },
  });
  await module.close();
});
