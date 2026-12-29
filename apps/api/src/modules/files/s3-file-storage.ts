import { Readable } from "node:stream";

import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import type { OnModuleDestroy } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";

import type { ByteRange } from "./byte-range.js";
import { FileStorage, LocalFileStorage } from "./file-storage.js";

export function createFileStorage(config: ConfigService): FileStorage {
  const driver = config.get<string>("FILE_STORAGE_DRIVER") ?? "local";
  if (driver === "local") return new LocalFileStorage(config);
  if (driver !== "s3") throw new Error("Неизвестный FILE_STORAGE_DRIVER");

  function required(name: string) {
    const value = config.get<string>(name)?.trim();
    if (!value) throw new Error(`Не задана переменная ${name}`);
    return value;
  }

  const bucket = required("S3_BUCKET");
  const client = new S3Client({
    region: "ru-central1",
    endpoint: "https://storage.yandexcloud.net",
    forcePathStyle: true,
    // Передаём известный размер файла без поточного формата aws-chunked.
    requestChecksumCalculation: "WHEN_REQUIRED",
    credentials: {
      accessKeyId: required("S3_ACCESS_KEY_ID"),
      secretAccessKey: required("S3_SECRET_ACCESS_KEY"),
    },
  });
  return new S3FileStorage(client, bucket);
}

export class S3FileStorage extends FileStorage implements OnModuleDestroy {
  constructor(
    private readonly client: S3Client,
    private readonly bucket: string,
  ) {
    super();
  }

  async put(key: string, source: Readable, size: number) {
    // SDK передаёт поток через pipe, который не переносит ошибку чтения в HTTP-запрос.
    const controller = new AbortController();
    const abort = (error: Error) => controller.abort(error);
    source.once("error", abort);
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: source,
          ContentLength: size,
        }),
        { abortSignal: controller.signal },
      );
    } catch (error) {
      controller.signal.throwIfAborted();
      throw error;
    } finally {
      source.off("error", abort);
      source.destroy();
    }
  }

  async read(key: string, range?: ByteRange) {
    try {
      const { Body } = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Range: range && `bytes=${range.start}-${range.end}`,
        }),
      );
      if (!(Body instanceof Readable))
        throw new Error("S3 не вернул поток файла");
      return Body;
    } catch (error) {
      if (error instanceof NoSuchKey) return null;
      throw error;
    }
  }

  async copy(from: string, to: string) {
    try {
      await this.client.send(
        new CopyObjectCommand({
          Bucket: this.bucket,
          CopySource: `${this.bucket}/${from}`,
          Key: to,
        }),
      );
      return true;
    } catch (error) {
      if (error instanceof S3ServiceException && error.name === "NoSuchKey")
        return false;
      throw error;
    }
  }

  async remove(key: string) {
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
    );
  }

  onModuleDestroy() {
    this.client.destroy();
  }
}
