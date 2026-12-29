import { once } from "node:events";
import { constants, createReadStream, createWriteStream } from "node:fs";
import { copyFile, mkdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import type { ByteRange } from "./byte-range.js";

// Локально файлы лежат на диске, на стенде и в проде — в S3 (ADR-0025).
export abstract class FileStorage {
  abstract put(key: string, source: Readable, size: number): Promise<void>;
  abstract read(key: string, range?: ByteRange): Promise<Readable | null>;
  abstract copy(from: string, to: string): Promise<boolean>;
  abstract remove(key: string): Promise<void>;
}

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
    try {
      if (!(await stat(path)).isFile()) return null;
      const stream = createReadStream(path, range);
      // Между stat и открытием файл могут удалить при замене аватара.
      await once(stream, "open");
      return stream;
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT")
        return null;
      throw error;
    }
  }

  async copy(from: string, to: string) {
    const target = this.path(to);
    await mkdir(dirname(target), { recursive: true });
    try {
      await copyFile(this.path(from), target, constants.COPYFILE_EXCL);
      return true;
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT")
        return false;
      throw error;
    }
  }

  async remove(key: string) {
    await rm(this.path(key), { force: true });
  }

  private path(key: string) {
    return join(this.root, key);
  }
}
