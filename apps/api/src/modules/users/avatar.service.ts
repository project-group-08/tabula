import { randomUUID } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";

import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnsupportedMediaTypeException,
} from "@nestjs/common";
import { AVATAR_MAX_PIXELS } from "@tabula/contracts/common";
import {
  UploadAvatarMetaSchema,
  type Avatar,
} from "@tabula/contracts/http/profile";
import sharp from "sharp";

import type { Prisma } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { AssetsService } from "../files/assets.service.js";
import { matchesSignature } from "../files/file-signature.js";
import { FileStorage } from "../files/file-storage.js";
import type { UploadedFile } from "../files/files.service.js";

const AVATAR_SIDE = 512;
const AVATAR_QUALITY = 85;

async function prepareAvatar(path: string): Promise<UploadedFile> {
  const source = await readFile(path);
  let webp: Buffer;
  try {
    webp = await sharp(source, {
      limitInputPixels: AVATAR_MAX_PIXELS,
      failOn: "warning",
    })
      .autoOrient()
      .resize(AVATAR_SIDE, AVATAR_SIDE, { fit: "cover", position: "centre" })
      .webp({ quality: AVATAR_QUALITY })
      .toBuffer();
  } catch {
    throw new UnsupportedMediaTypeException(
      "Изображение повреждено или превышает лимит пикселей",
    );
  }
  // После декодирования исходник больше не нужен, достаточно одного временного файла.
  await writeFile(path, webp);
  return {
    path,
    originalname: "avatar.webp",
    mimetype: "image/webp",
    size: webp.length,
  };
}

export function avatarUrl(userId: number, key: string) {
  const version = key.slice(key.lastIndexOf("/") + 1);
  return `/api/users/${userId}/avatar?v=${encodeURIComponent(version)}`;
}

@Injectable()
export class AvatarService {
  private readonly logger = new Logger(AvatarService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AssetsService) private readonly assets: AssetsService,
    @Inject(FileStorage) private readonly storage: FileStorage,
  ) {}

  async upload(userId: number, file: UploadedFile): Promise<Avatar> {
    try {
      const meta = UploadAvatarMetaSchema.safeParse({
        mime: file.mimetype,
        size: file.size,
      });
      if (
        !meta.success ||
        !(await matchesSignature(file.path, meta.data.mime))
      ) {
        throw new UnsupportedMediaTypeException(
          "Ожидается изображение PNG, JPEG или WebP",
        );
      }
      const avatar = await prepareAvatar(file.path);
      const profile = await this.prisma.userProfile.upsert({
        where: { user_id: userId },
        create: { user_id: userId },
        update: {},
        select: { avatar_key: true },
      });
      const id = randomUUID();
      const path = `users/${userId}/avatar/${id}`;
      await this.assets.store(
        {
          id,
          path,
          uploaded_by: userId,
          original_name: avatar.originalname,
          mime: avatar.mimetype,
          size_bytes: avatar.size,
        },
        avatar,
      );
      try {
        await this.replace(userId, profile.avatar_key, path);
      } catch (error) {
        if (error instanceof ConflictException)
          await this.assets.discard({ id, path });
        throw error;
      }
      return { avatarUrl: avatarUrl(userId, path) };
    } finally {
      try {
        await rm(file.path, { force: true });
      } catch {
        this.logger.warn("Не удалось удалить временный файл аватара");
      }
    }
  }

  async remove(userId: number) {
    const profile = await this.prisma.userProfile.findUnique({
      where: { user_id: userId },
      select: { avatar_key: true },
    });
    if (profile?.avatar_key)
      await this.replace(userId, profile.avatar_key, null);
  }

  private async replace(
    userId: number,
    previous: string | null,
    next: string | null,
  ) {
    const old = await this.prisma.$transaction(async (tx) => {
      // Не затираем фото, если параллельный запрос уже успел его заменить.
      const changed = await tx.userProfile.updateMany({
        where: { user_id: userId, avatar_key: previous },
        data: { avatar_key: next },
      });
      if (!changed.count) throw new ConflictException("Аватар уже изменился");
      if (next) {
        const ready = await tx.asset.updateMany({
          where: { path: next, status: "pending", deleted_at: null },
          data: { status: "ready" },
        });
        if (!ready.count)
          throw new ConflictException("Загрузка аватара устарела");
      }
      if (!previous || !previous.startsWith(`users/${userId}/avatar/`))
        return null;
      const asset = await tx.asset.findUnique({
        where: { path: previous, uploaded_by: userId, status: "ready" },
        select: { id: true, path: true },
      });
      if (asset) {
        await tx.asset.update({
          where: { id: asset.id },
          data: { status: "deleting", deleted_at: new Date() },
        });
      }
      return asset;
    });
    if (old) await this.assets.discard(old);
  }

  async read(userId: number, viewerId: number) {
    let previous: string | undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      // Доступ и версия должны относиться к одному снимку, даже при повторном чтении.
      const photo = await this.prisma.$transaction(
        async (tx) => {
          if (
            userId !== viewerId &&
            !(await this.shareAccess(tx, userId, viewerId))
          )
            return null;
          const profile = await tx.userProfile.findUnique({
            where: { user_id: userId },
            select: { avatar_key: true },
          });
          const path = profile?.avatar_key;
          if (!path?.startsWith(`users/${userId}/avatar/`) || path === previous)
            return null;
          const asset = await tx.asset.findUnique({
            where: {
              path,
              uploaded_by: userId,
              status: "ready",
              deleted_at: null,
            },
            select: { mime: true, size_bytes: true },
          });
          return { path, asset };
        },
        { isolationLevel: "RepeatableRead" },
      );
      if (!photo) break;
      const { path, asset } = photo;
      if (asset) {
        const stream = await this.storage.read(path);
        if (stream)
          return { stream, mime: asset.mime, size: Number(asset.size_bytes) };
      }
      previous = path;
    }
    throw new NotFoundException("Аватар не найден");
  }

  private async shareAccess(
    tx: Prisma.TransactionClient,
    userId: number,
    viewerId: number,
  ) {
    const participants = [userId, viewerId].map((id) => ({
      members: { some: { user_id: id } },
    }));
    const workspace = await tx.workspace.findFirst({
      where: { AND: participants },
      select: { id: true },
    });
    if (workspace) return true;
    // Одна и та же доска может быть доступна одному через пространство, другому напрямую.
    const board = await tx.board.findFirst({
      where: {
        deleted_at: null,
        AND: participants.map((member) => ({
          OR: [member, { workspace: member }],
        })),
      },
      select: { id: true },
    });
    return Boolean(board);
  }
}
