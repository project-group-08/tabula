import { createReadStream } from "node:fs";

import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";

import type { Prisma } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { FileStorage } from "./file-storage.js";
import type { UploadedFile } from "./files.service.js";

export type StoredAsset = { id: string; path: string };

const SWEEP_EVERY_MS = 10 * 60 * 1000;
const SWEEP_BATCH = 100;
const STALE_UPLOAD_MS = 60 * 60 * 1000;

@Injectable()
export class AssetsService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(AssetsService.name);
  private sweeper: NodeJS.Timeout | undefined;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(FileStorage) private readonly storage: FileStorage,
  ) {}

  onApplicationBootstrap() {
    this.sweeper = setInterval(() => {
      this.sweep().catch((error: unknown) => {
        this.logger.warn(`Не удалось убрать файлы: ${String(error)}`);
      });
    }, SWEEP_EVERY_MS);
    this.sweeper.unref();
  }

  onApplicationShutdown() {
    clearInterval(this.sweeper);
  }

  async sweep() {
    await this.prisma.asset.updateMany({
      where: {
        status: { in: ["pending", "failed"] },
        created_at: { lt: new Date(Date.now() - STALE_UPLOAD_MS) },
      },
      data: { status: "deleting", deleted_at: new Date() },
    });

    let after: string | undefined;
    for (;;) {
      const assets = await this.prisma.asset.findMany({
        where: { status: "deleting", ...(after ? { id: { gt: after } } : {}) },
        select: { id: true, path: true },
        orderBy: { id: "asc" },
        take: SWEEP_BATCH,
      });
      for (const asset of assets) {
        await this.discard(asset);
      }
      if (assets.length < SWEEP_BATCH) {
        return;
      }
      after = assets.at(-1)!.id;
    }
  }

  async store(
    asset: Prisma.AssetUncheckedCreateInput & StoredAsset,
    file: UploadedFile,
  ) {
    await this.prisma.asset.create({ data: asset });

    try {
      await this.storage.put(
        asset.path,
        createReadStream(file.path),
        file.size,
      );
    } catch (error) {
      await this.storage.remove(asset.path).catch(() => undefined);
      await this.prisma.asset.updateMany({
        where: { id: asset.id, status: "pending" },
        data: { status: "failed" },
      });
      throw error;
    }
  }

  async copy(
    asset: Prisma.AssetUncheckedCreateInput & StoredAsset,
    from: string,
  ) {
    await this.prisma.asset.create({ data: asset });
    if (await this.storage.copy(from, asset.path)) {
      return true;
    }
    await this.abandon([asset.id]);
    return false;
  }

  async abandon(ids: string[]) {
    await this.prisma.asset.updateMany({
      where: { id: { in: ids }, status: "pending" },
      data: { status: "deleting", deleted_at: new Date() },
    });
  }

  async discard(asset: StoredAsset) {
    try {
      await this.storage.remove(asset.path);
      await this.prisma.asset.update({
        where: { id: asset.id },
        data: { status: "deleted", deleted_at: new Date() },
      });
    } catch {
      return;
    }
  }
}
