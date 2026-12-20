import "reflect-metadata";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Test } from "@nestjs/testing";
import { vi } from "vitest";
import * as Y from "yjs";

import { AppModule } from "../src/app.module.js";
import { Prisma } from "../src/generated/prisma/client.js";
import { AuthEmailQueue } from "../src/modules/auth/auth-email.queue.js";
import { hashAuthToken } from "../src/modules/auth/auth-token.js";
import {
  BoardDocumentStore,
  type StoredBoardDocument,
  type StoredVersionSnapshot,
  type VersionEditor,
} from "../src/modules/boards/sync/board-document.store.js";
import type { BoardRoom } from "../src/modules/boards/sync/board-room.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

export const appOrigin = "https://tabula.example.test";
export const boardId = "0b8f2f6c-3f8e-4c41-9a5e-6a3f1c2d4e5f";
export const ownerId = 1;
export const guestId = 2;

const token = randomBytes(32).toString("base64url");
export const sessionCookie = `tabula_access=${token}`;
// Вторая сессия всегда принадлежит гостю: нужна, когда на доске двое.
const guestToken = randomBytes(32).toString("base64url");
export const guestCookie = `tabula_access=${guestToken}`;
const guestHash = Buffer.from(hashAuthToken(guestToken));

export const userNames = new Map([
  [ownerId, "Никита"],
  [guestId, "Катя"],
]);

function userRecord(id: number) {
  return { id, username: userNames.get(id) ?? null };
}

export const workspaceId = "7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f";

type BoardRow = {
  id: string;
  workspace_id: string;
  title: string;
  created_by: number;
  created_at: Date;
  updated_at: Date;
  deleted_at: Date | null;
  deleted_by: number | null;
  snapshot: Uint8Array | null;
};

// Подмножество условий Prisma, которое строит BoardsService для списка и корзины.
type BoardWhere = {
  workspace_id?: string;
  deleted_at?: null | { not: null };
  created_by?: number | { not: number };
  title?: { contains: string; mode: "insensitive" };
  updated_at?: { gte: Date };
};
type BoardOrder = Partial<Record<keyof BoardRow, "asc" | "desc">>;

function matchesBoard(row: BoardRow, where: BoardWhere) {
  if (
    where.workspace_id !== undefined &&
    row.workspace_id !== where.workspace_id
  )
    return false;
  if (where.deleted_at === null && row.deleted_at !== null) return false;
  if (where.deleted_at && row.deleted_at === null) return false;
  if (
    typeof where.created_by === "number" &&
    row.created_by !== where.created_by
  )
    return false;
  if (
    typeof where.created_by === "object" &&
    row.created_by === where.created_by.not
  )
    return false;
  if (where.title && !matchesLike(row.title, where.title.contains))
    return false;
  if (where.updated_at && row.updated_at < where.updated_at.gte) return false;
  return true;
}

function matchesLike(text: string, contains: string) {
  let pattern = "";
  for (let index = 0; index < contains.length; index += 1) {
    const char = contains[index]!;
    if (char === "%") pattern += ".*";
    else if (char === "_") pattern += ".";
    else {
      const literal = char === "\\" ? (contains[(index += 1)] ?? "") : char;
      pattern += literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(pattern, "isu").test(text);
}

function compareBoards(a: BoardRow, b: BoardRow, orderBy: BoardOrder[]) {
  for (const order of orderBy) {
    for (const [field, direction] of Object.entries(order)) {
      const left = a[field as keyof BoardRow];
      const right = b[field as keyof BoardRow];
      const sign = direction === "desc" ? -1 : 1;
      if (left instanceof Date && right instanceof Date) {
        if (left.getTime() !== right.getTime())
          return sign * (left.getTime() - right.getTime());
      } else if (left !== right) {
        return sign * String(left).localeCompare(String(right));
      }
    }
  }
  return 0;
}

type WorkspaceWhere = {
  id: string;
  personal_user_id: null;
  members: { some: { user_id: number; role: "owner" } };
};

type AssetStatus = "pending" | "ready" | "failed" | "deleting" | "deleted";

type AssetRow = {
  id: string;
  board_id: string | null;
  uploaded_by: number;
  mime: string;
  size_bytes: number;
  original_name: string;
  path: string;
  status: AssetStatus;
  created_at: Date;
  deleted_at: Date | null;
};

type AssetWhere = {
  OR?: AssetWhere[];
  id?: string | { gt: string };
  board_id?: string;
  status?: AssetStatus | { in: AssetStatus[] };
  created_at?: { lt: Date };
};

function matchesAsset(row: AssetRow, where: AssetWhere): boolean {
  if (where.OR && !where.OR.some((part) => matchesAsset(row, part)))
    return false;
  if (typeof where.id === "string" && row.id !== where.id) return false;
  if (typeof where.id === "object" && row.id <= where.id.gt) return false;
  if (where.board_id !== undefined && row.board_id !== where.board_id)
    return false;
  if (typeof where.status === "string" && row.status !== where.status)
    return false;
  if (typeof where.status === "object" && !where.status.in.includes(row.status))
    return false;
  if (where.created_at && row.created_at >= where.created_at.lt) return false;
  return true;
}

export function mockDatabase(
  userId = ownerId,
  guestRole: "editor" | "viewer" | null = null,
) {
  const members = new Map<number, "owner" | "editor" | "viewer">([
    [ownerId, "owner"],
  ]);
  if (guestRole) {
    members.set(guestId, guestRole);
  }
  const findMember = ({
    where: { workspace_id_user_id: key },
  }: {
    where: { workspace_id_user_id: { workspace_id: string; user_id: number } };
  }) => {
    const role =
      key.workspace_id.toLowerCase() === workspaceId
        ? members.get(key.user_id)
        : undefined;
    return Promise.resolve(
      role
        ? {
            role,
            assigned_role: {
              permissions:
                role === "viewer"
                  ? []
                  : [{ permission_code: "workspace.board.create" }],
            },
          }
        : null,
    );
  };
  const boardMembers = new Map<string, "owner" | "editor" | "viewer">();
  const findBoardMember = ({
    where: { board_id_user_id: key },
  }: {
    where: { board_id_user_id: { board_id: string; user_id: number } };
  }) => {
    const role = boardMembers.get(`${key.board_id}:${key.user_id}`);
    return Promise.resolve(role ? { role } : null);
  };
  const ownsWorkspace = (where: WorkspaceWhere) =>
    where.id === workspaceId &&
    where.personal_user_id === null &&
    members.get(where.members.some.user_id) === where.members.some.role;
  const boards = new Map<string, BoardRow>([
    [
      boardId,
      {
        id: boardId,
        workspace_id: workspaceId,
        title: "Мозговой штурм: онбординг",
        created_by: ownerId,
        created_at: new Date("2026-12-01T09:00:00.000Z"),
        updated_at: new Date("2026-12-06T10:24:00.000Z"),
        deleted_at: null,
        deleted_by: null,
        snapshot: null,
      },
    ],
  ]);
  const assets = new Map<string, AssetRow>();

  const findBoard = ({ where }: { where: { id: string } }) => {
    const row = boards.get(where.id.toLowerCase());
    return Promise.resolve(row?.deleted_at === null ? row : null);
  };
  const findBoardById = ({ where }: { where: { id: string } }) =>
    Promise.resolve(boards.get(where.id.toLowerCase()) ?? null);
  const createBoard = ({
    data,
  }: {
    data: Pick<BoardRow, "id" | "workspace_id" | "title" | "created_by"> & {
      snapshot?: Uint8Array;
    };
  }) => {
    if (boards.has(data.id)) {
      return Promise.reject(uniqueViolation());
    }
    const row: BoardRow = {
      ...data,
      workspace_id: data.workspace_id.toLowerCase(),
      created_at: new Date("2026-12-07T12:00:00.000Z"),
      updated_at: new Date("2026-12-07T12:00:00.000Z"),
      deleted_at: null,
      deleted_by: null,
      snapshot: data.snapshot ?? null,
    };
    boards.set(row.id, row);
    return Promise.resolve(row);
  };
  const withPeople = (row: BoardRow) => ({
    ...row,
    creator: userRecord(row.created_by),
    deleter: row.deleted_by === null ? null : userRecord(row.deleted_by),
  });
  const findBoards = ({
    where,
    orderBy,
    take,
    cursor,
    skip = 0,
  }: {
    where: BoardWhere;
    orderBy: BoardOrder | BoardOrder[];
    take?: number;
    cursor?: { id: string };
    skip?: number;
  }) => {
    let rows = [...boards.values()]
      .filter((row) => matchesBoard(row, where))
      .sort((a, b) => compareBoards(a, b, [orderBy].flat()));
    if (cursor) {
      rows = rows.slice(rows.findIndex((row) => row.id === cursor.id) + skip);
    }
    return Promise.resolve(rows.slice(0, take).map(withPeople));
  };
  const updateBoard = ({
    where,
    data,
  }: {
    where: { id: string; workspace_id?: string; deleted_at?: null };
    data: Partial<Pick<BoardRow, "title" | "deleted_at" | "deleted_by">>;
  }) => {
    const current = boards.get(where.id);
    if (
      !current ||
      (where.workspace_id !== undefined &&
        current.workspace_id !== where.workspace_id) ||
      (where.deleted_at === null && current.deleted_at !== null)
    ) {
      return Promise.reject(notFound());
    }
    const row = { ...current, ...data };
    boards.set(row.id, row);
    return Promise.resolve(row);
  };
  // Prisma отдаёт BIGINT как bigint: мок делает так же.
  const toRecord = (row: AssetRow) => ({
    ...row,
    size_bytes: BigInt(row.size_bytes),
  });
  const createAsset = ({
    data,
  }: {
    data: Omit<AssetRow, "status" | "created_at" | "deleted_at">;
  }) => {
    const row: AssetRow = {
      ...data,
      status: "pending",
      created_at: new Date("2026-12-06T10:30:00.000Z"),
      deleted_at: null,
    };
    assets.set(row.id, row);
    return Promise.resolve(toRecord(row));
  };
  const updateAsset = ({
    where: { board, ...where },
    data,
  }: {
    where: Partial<Pick<AssetRow, "board_id" | "status" | "deleted_at">> & {
      id: string;
      board?: { deleted_at: null };
    };
    data: Partial<Pick<AssetRow, "status" | "deleted_at">>;
  }) => {
    const current = assets.get(where.id);
    const owner = current?.board_id ? boards.get(current.board_id) : undefined;
    if (
      !current ||
      Object.entries(where).some(
        ([field, value]) => current[field as keyof AssetRow] !== value,
      ) ||
      (board && owner?.deleted_at !== null)
    ) {
      return Promise.reject(notFound());
    }
    const row = { ...current, ...data };
    assets.set(row.id, row);
    return Promise.resolve(toRecord(row));
  };
  const updateAssets = ({
    where: { board: boardWhere, ...where },
    data,
  }: {
    where: AssetWhere & { board?: { workspace: WorkspaceWhere } };
    data: Partial<Pick<AssetRow, "board_id" | "status" | "deleted_at">>;
  }) => {
    let count = 0;
    for (const row of assets.values()) {
      const board = row.board_id ? boards.get(row.board_id) : undefined;
      const matches =
        matchesAsset(row, where) &&
        (!boardWhere ||
          (board !== undefined &&
            ownsWorkspace(boardWhere.workspace) &&
            board.workspace_id === boardWhere.workspace.id));
      if (!matches) continue;
      assets.set(row.id, { ...row, ...data });
      count += 1;
    }
    return Promise.resolve({ count });
  };
  const findAsset = ({
    where,
  }: {
    where: Pick<AssetRow, "id" | "status" | "deleted_at"> & {
      board_id: string;
    };
  }) => {
    const row = assets.get(where.id);
    const matches =
      row?.board_id === where.board_id &&
      row.status === where.status &&
      row.deleted_at === where.deleted_at;
    return Promise.resolve(matches ? toRecord(row) : null);
  };
  const findAssets = ({
    where,
    orderBy,
    take,
  }: {
    where: AssetWhere;
    orderBy: { id?: "asc"; created_at?: "asc" };
    take: number;
  }) => {
    const key = orderBy.id ? "id" : "created_at";
    return Promise.resolve(
      [...assets.values()]
        .filter((row) => matchesAsset(row, where))
        .sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0))
        .slice(0, take)
        .map(({ id, path }) => ({ id, path })),
    );
  };
  // id сессии совпадает с id пользователя: у каждого в тестах одна сессия.
  const revokedSessions = new Set<bigint>();
  const findSession = ({
    where,
  }: {
    where: { access_token_hash: Uint8Array };
  }) => {
    const id = guestHash.equals(where.access_token_hash) ? guestId : userId;
    return Promise.resolve(
      revokedSessions.has(BigInt(id))
        ? null
        : {
            id: BigInt(id),
            refresh_expires_at: new Date(Date.now() + 60 * 60 * 1000),
            user: userRecord(id),
          },
    );
  };
  const findActiveSession = ({ where }: { where: { id: bigint } }) =>
    Promise.resolve(
      revokedSessions.has(where.id)
        ? null
        : { refresh_expires_at: new Date(Date.now() + 60 * 60 * 1000) },
    );

  const deleteBoards = ({
    where,
  }: {
    where: { id: string; deleted_at: { not: null } };
  }) => {
    const row = boards.get(where.id);
    if (!row || row.deleted_at === null) return Promise.resolve({ count: 0 });
    if ([...assets.values()].some((asset) => asset.board_id === row.id)) {
      return Promise.reject(new Error("Foreign key violation"));
    }
    boards.delete(row.id);
    return Promise.resolve({ count: 1 });
  };
  const findWorkspace = ({ where }: { where: WorkspaceWhere }) =>
    Promise.resolve(ownsWorkspace(where) ? { logo: null } : null);
  const deleteWorkspaces = ({ where }: { where: WorkspaceWhere }) => {
    if (!ownsWorkspace(where)) return Promise.resolve({ count: 0 });
    const removed = [...boards.values()].filter(
      (board) => board.workspace_id === where.id,
    );
    if (
      [...assets.values()].some((asset) =>
        removed.some((board) => board.id === asset.board_id),
      )
    ) {
      return Promise.reject(new Error("Foreign key violation"));
    }
    for (const board of removed) boards.delete(board.id);
    return Promise.resolve({ count: 1 });
  };
  const client = {
    assets,
    revokedSessions,
    boards,
    members,
    boardMembers,
    workspaceMember: {
      findUnique: vi.fn<typeof findMember>(findMember),
    },
    boardMember: {
      findUnique: vi.fn<typeof findBoardMember>(findBoardMember),
    },
    workspace: {
      findFirst: vi.fn<typeof findWorkspace>(findWorkspace),
      deleteMany: vi.fn<typeof deleteWorkspaces>(deleteWorkspaces),
    },
    $queryRaw: vi.fn<() => Promise<unknown[]>>().mockResolvedValue([]),
    board: {
      findFirst: vi.fn<typeof findBoard>(findBoard),
      findUnique: vi.fn<typeof findBoardById>(findBoardById),
      create: vi.fn<typeof createBoard>(createBoard),
      update: vi.fn<typeof updateBoard>(updateBoard),
      findMany: vi.fn<typeof findBoards>(findBoards),
      deleteMany: vi.fn<typeof deleteBoards>(deleteBoards),
    },
    asset: {
      create: vi.fn<typeof createAsset>(createAsset),
      update: vi.fn<typeof updateAsset>(updateAsset),
      updateMany: vi.fn<typeof updateAssets>(updateAssets),
      findFirst: vi.fn<typeof findAsset>(findAsset),
      findMany: vi.fn<typeof findAssets>(findAssets),
    },
    session: {
      findUnique: vi.fn<typeof findSession>(findSession),
      findFirst: vi.fn<typeof findActiveSession>(findActiveSession),
    },
  };
  return {
    ...client,
    $transaction: <T>(run: (tx: typeof client) => Promise<T>) => run(client),
  };
}

function notFound() {
  return new Prisma.PrismaClientKnownRequestError("Not found", {
    code: "P2025",
    clientVersion: "test",
  });
}

// Как Prisma при нарушении первичного ключа.
function uniqueViolation() {
  return new Prisma.PrismaClientKnownRequestError("Unique", {
    code: "P2002",
    clientVersion: "test",
  });
}

// Журнал и снимок в памяти: проверяем порядок «сохранить, потом разослать» без базы.
export class InMemoryBoardDocumentStore extends BoardDocumentStore {
  snapshot: Uint8Array | null = null;
  journal: Uint8Array[] = [];
  compactions = 0;
  failAppend = false;
  exists = true;
  // Новые в конце; listVersions отдаёт их от новых к старым.
  versions: (StoredVersionSnapshot & { editors: VersionEditor[] })[] = [];

  load(): Promise<StoredBoardDocument> {
    const parts = [this.snapshot, ...this.journal].filter(
      (part): part is Uint8Array => part !== null,
    );
    return Promise.resolve({
      exists: this.exists,
      state: parts.length > 0 ? Y.mergeUpdates(parts) : null,
      journalLength: this.journal.length,
      lastVersionAt: this.versions.at(-1)?.createdAt ?? null,
    });
  }

  appendUpdate(_: string, update: Uint8Array) {
    if (this.failAppend) {
      return Promise.reject(new Error("База недоступна"));
    }
    this.journal.push(update);
    return Promise.resolve();
  }

  compactJournal() {
    this.compactions += 1;
    if (this.journal.length > 0) {
      this.snapshot = Y.mergeUpdates(
        [this.snapshot, ...this.journal].filter(
          (part): part is Uint8Array => part !== null,
        ),
      );
      this.journal = [];
    }
    return Promise.resolve();
  }

  saveVersion(
    _: string,
    snapshot: Uint8Array,
    editors: readonly VersionEditor[],
    notAfter?: Date,
  ) {
    const last = this.versions.at(-1);
    if (notAfter && last && last.createdAt > notAfter) {
      return Promise.resolve(false);
    }
    const author = editors[0];
    this.versions.push({
      id: crypto.randomUUID(),
      createdAt: new Date(),
      author: author ? userRecord(author.userId) : null,
      editors: [...editors],
      snapshot,
    });
    return Promise.resolve(true);
  }

  listVersions(_: string, cursor: string | undefined, limit: number) {
    const newest = [...this.versions].reverse();
    const start = cursor
      ? newest.findIndex((version) => version.id === cursor) + 1
      : 0;
    return Promise.resolve(
      newest
        .slice(start, start + limit)
        .map(({ id, createdAt, author, editors }) => ({
          id,
          createdAt,
          author,
          editors: editors.map(({ userId }) => userRecord(userId)),
        })),
    );
  }

  loadVersion(_: string, versionId: string) {
    return Promise.resolve(
      this.versions.find((version) => version.id === versionId) ?? null,
    );
  }
}

export class BusyBoardDocumentStore extends InMemoryBoardDocumentStore {
  edits = 0;
  room: BoardRoom | undefined;

  override async appendUpdate(boardId: string, update: Uint8Array) {
    await super.appendUpdate(boardId, update);
    await new Promise((resolve) => setTimeout(resolve, 1));
    if (this.room && this.edits > 0) {
      this.edits -= 1;
      this.room.document.getMap("apeiro:elements").set("counter", this.edits);
    }
  }
}

// redisUrl включает рассылку между инстансами; без него Redis явно выключен, чтобы
// REDIS_URL из локального .env не попал в тесты.
export async function setupBoardApp(
  database: ReturnType<typeof mockDatabase>,
  documents: BoardDocumentStore = new InMemoryBoardDocumentStore(),
  redisUrl = "",
) {
  const storageDir = await mkdtemp(join(tmpdir(), "tabula-files-test-"));
  vi.stubEnv("APP_URL", appOrigin);
  vi.stubEnv("FILE_STORAGE_DIR", storageDir);
  vi.stubEnv("REDIS_URL", redisUrl);

  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService)
    .useValue(database)
    .overrideProvider(AuthEmailQueue)
    .useValue({ enqueue: vi.fn<AuthEmailQueue["enqueue"]>() })
    .overrideProvider(BoardDocumentStore)
    .useValue(documents)
    .compile();
  const app = module.createNestApplication({ logger: false });
  app.setGlobalPrefix("api");
  await app.listen(0, "127.0.0.1");
  const url = `${await app.getUrl()}/api`;

  return {
    url,
    origin: url.replace(/\/api$/, ""),
    storageDir,
    get: <T>(token: abstract new (...args: never[]) => T) => app.get(token),
    close: async () => {
      await app.close();
      await rm(storageDir, { recursive: true, force: true });
    },
  };
}
