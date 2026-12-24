import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";

import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnsupportedMediaTypeException,
} from "@nestjs/common";
import {
  UploadAvatarMetaSchema,
  type Avatar,
} from "@tabula/contracts/http/profile";

import { PrismaService } from "../../prisma/prisma.service.js";
import { AssetsService } from "../files/assets.service.js";
import { matchesSignature } from "../files/file-signature.js";
import { FileStorage } from "../files/file-storage.js";
import type { UploadedFile } from "../files/files.service.js";

export function avatarUrl(userId: number, key: string) {
  const version = key.slice(key.lastIndexOf("/") + 1);
  return `/api/users/${userId}/avatar?v=${encodeURIComponent(version)}`;
}

@Injectable()
export class AvatarService {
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
          original_name: "avatar",
          mime: meta.data.mime,
          size_bytes: file.size,
        },
        file,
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
      await rm(file.path, { force: true });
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
    if (userId !== viewerId && !(await this.shareAccess(userId, viewerId))) {
      throw new NotFoundException("Аватар не найден");
    }
    const profile = await this.prisma.userProfile.findUnique({
      where: { user_id: userId },
      select: { avatar_key: true },
    });
    const path = profile?.avatar_key;
    if (!path?.startsWith(`users/${userId}/avatar/`))
      throw new NotFoundException("Аватар не найден");
    const asset = await this.prisma.asset.findUnique({
      where: { path, uploaded_by: userId, status: "ready", deleted_at: null },
      select: { mime: true, size_bytes: true },
    });
    if (!asset) throw new NotFoundException("Аватар не найден");
    const stream = await this.storage.read(path);
    if (!stream) throw new NotFoundException("Аватар не найден");
    return { stream, mime: asset.mime, size: Number(asset.size_bytes) };
  }

  private async shareAccess(userId: number, viewerId: number) {
    const participants = [userId, viewerId].map((id) => ({
      members: { some: { user_id: id } },
    }));
    const workspace = await this.prisma.workspace.findFirst({
      where: { AND: participants },
      select: { id: true },
    });
    if (workspace) return true;
    // Одна и та же доска может быть доступна одному через пространство, другому напрямую.
    const board = await this.prisma.board.findFirst({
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
