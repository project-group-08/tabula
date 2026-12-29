import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";

import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from "@nestjs/common";
import { FILE_MIME_TYPES, canEditBoard } from "@tabula/contracts/common";
import {
  type BoardFile,
  type FileMime,
  FileMimeSchema,
  UploadFileMetaSchema,
} from "@tabula/contracts/http/files";

import { type Asset, Prisma } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { type BoardAccess, BoardsService } from "../boards/boards.service.js";
import { AssetsService } from "./assets.service.js";
import { BoardImageService } from "./board-image.service.js";
import { parseByteRange } from "./byte-range.js";
import { matchesEntityTag } from "./entity-tag.js";
import { matchesSignature } from "./file-signature.js";
import { FileStorage } from "./file-storage.js";

export type UploadedFile = {
  path: string;
  originalname: string;
  mimetype: string;
  size: number;
};

const NAME_MAX_LENGTH = 255;

@Injectable()
export class FilesService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(FileStorage) private readonly storage: FileStorage,
    @Inject(AssetsService) private readonly assets: AssetsService,
    @Inject(BoardImageService) private readonly images: BoardImageService,
    @Inject(BoardsService) private readonly boards: BoardsService,
  ) {}

  async upload(
    { user, board }: BoardAccess,
    file: UploadedFile,
  ): Promise<BoardFile> {
    try {
      const meta = await checkFile(file);
      const prepared = isImage(meta.mime)
        ? await this.images.prepare(file)
        : file;
      const id = randomUUID();
      const path = `boards/${board.id}/${id}`;
      await this.assets.store(
        {
          id,
          board_id: board.id,
          uploaded_by: user.id,
          mime: prepared.mimetype,
          size_bytes: prepared.size,
          original_name: cleanName(file.originalname),
          path,
        },
        prepared,
      );

      const record = await this.boards
        .getAccess(user, board.id)
        .then(({ role }) => {
          if (!canEditBoard(role)) {
            throw new ForbiddenException("Недостаточно прав на доске");
          }
          return this.prisma.asset.update({
            where: {
              id,
              board_id: board.id,
              status: "pending",
              deleted_at: null,
              board: { deleted_at: null },
            },
            data: { status: "ready" },
          });
        })
        .catch(async (error: unknown) => {
          await this.assets.discard({ id, path });
          throw error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === "P2025"
            ? new NotFoundException("Доска не найдена")
            : error;
        });
      return toBoardFile(board.id, record);
    } finally {
      await rm(file.path, { force: true });
    }
  }

  async read(
    { board }: BoardAccess,
    fileId: string,
    rangeHeader?: string,
    ifNoneMatch?: string,
  ) {
    const record = await this.prisma.asset.findFirst({
      where: {
        id: fileId,
        board_id: board.id,
        status: "ready",
        deleted_at: null,
      },
    });
    if (!record) {
      throw new NotFoundException("Файл не найден");
    }

    const file = toBoardFile(board.id, record);
    if (matchesEntityTag(ifNoneMatch, file.id)) {
      return { file, range: null, stream: null };
    }
    const range = parseByteRange(rangeHeader, file.size);
    if (range === "unsatisfiable") {
      return { file, range, stream: null };
    }

    const stream = await this.storage.read(record.path, range ?? undefined);
    if (!stream) {
      throw new NotFoundException("Файл не найден");
    }

    return { file, range, stream };
  }
}

async function checkFile(file: UploadedFile) {
  if (!FileMimeSchema.safeParse(file.mimetype).success) {
    throw new UnsupportedMediaTypeException("Этот тип файла не поддерживается");
  }

  const meta = UploadFileMetaSchema.safeParse({
    mime: file.mimetype,
    size: file.size,
  });
  if (!meta.success) {
    throw new PayloadTooLargeException("Файл слишком большой");
  }
  if (!(await matchesSignature(file.path, meta.data.mime))) {
    throw new UnsupportedMediaTypeException(
      "Содержимое файла не совпадает с его типом",
    );
  }

  return meta.data;
}

const graphemes = new Intl.Segmenter("ru", { granularity: "grapheme" });

function cleanName(name: string) {
  const base = (name.split(/[\\/]/).at(-1) ?? "")
    .replace(/\p{Cc}/gu, "")
    .trim();
  let clean = "";
  for (const { segment } of graphemes.segment(base)) {
    if (clean.length + segment.length > NAME_MAX_LENGTH) {
      break;
    }
    clean += segment;
  }
  return clean || "file";
}

function toBoardFile(boardId: string, record: Asset): BoardFile {
  const mime = FileMimeSchema.parse(record.mime);
  return {
    id: record.id,
    boardId,
    kind: isImage(mime) ? "image" : "audio",
    mime,
    size: Number(record.size_bytes),
    name: record.original_name,
    url: `/api/boards/${boardId}/files/${record.id}`,
    createdAt: record.created_at.toISOString(),
  };
}

function isImage(mime: FileMime) {
  return (FILE_MIME_TYPES.image as readonly string[]).includes(mime);
}
