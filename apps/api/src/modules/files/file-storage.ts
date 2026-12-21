import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import type { ByteRange } from "./byte-range.js";

// Адаптер нужен, чтобы в разработке и тестах файлы лежали на диске, а в проде в S3 (ADR-0016).
export abstract class FileStorage {
  abstract put(key: string, source: Readable): Promise<void>;
  abstract read(key: string, range?: ByteRange): Promise<Readable | null>;
  abstract remove(key: string): Promise<void>;
}

// TODO: адаптер S3 для прода; ему нужен SDK S3
@Injectable()
export class LocalFileStorage extends FileStorage {
  private readonly root: string;

  constructor(@Inject(ConfigService) config: ConfigService) {
    super();
    this.root =
      config.get<string>("FILE_STORAGE_DIR") || join(tmpdir(), "tabula-files");
  }

  async put(key: string, source: Readable) {
    const path = this.path(key);
    try {
      await mkdir(dirname(path), { recursive: true });
    } catch (error) {
      source.destroy();
      throw error;
    }
    await pipeline(source, createWriteStream(path, { flags: "wx" }));
  }

  async read(key: string, range?: ByteRange) {
    const path = this.path(key);
    const exists = await stat(path).then(
      (info) => info.isFile(),
      () => false,
    );
    return exists ? createReadStream(path, range) : null;
  }

  async remove(key: string) {
    await rm(this.path(key), { force: true });
  }

  private path(key: string) {
    return join(this.root, key);
  }
}
