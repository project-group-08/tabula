import { once } from "node:events";
import { createServer } from "node:http";
import { PassThrough, Readable } from "node:stream";
import { text } from "node:stream/consumers";

import { S3Client } from "@aws-sdk/client-s3";
import { ConfigService } from "@nestjs/config";
import { expect, it } from "vitest";

import { LocalFileStorage } from "../src/modules/files/file-storage.js";
import {
  createFileStorage,
  S3FileStorage,
} from "../src/modules/files/s3-file-storage.js";

it("выбирает диск локально и не подменяет ошибочную настройку S3 диском", () => {
  expect(
    createFileStorage(new ConfigService({ FILE_STORAGE_DRIVER: "local" })),
  ).toBeInstanceOf(LocalFileStorage);
  expect(() =>
    createFileStorage(new ConfigService({ FILE_STORAGE_DRIVER: "s33" })),
  ).toThrow("FILE_STORAGE_DRIVER");
  const config = {
    FILE_STORAGE_DRIVER: "s3",
    S3_BUCKET: "test",
    S3_ACCESS_KEY_ID: "test",
    S3_SECRET_ACCESS_KEY: "test",
  };
  for (const key of ["S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"]) {
    expect(() =>
      createFileStorage(new ConfigService({ ...config, [key]: " " })),
    ).toThrow(key);
  }
  const storage = createFileStorage(new ConfigService(config));
  expect(storage).toBeInstanceOf(S3FileStorage);
  if (storage instanceof S3FileStorage) storage.onModuleDestroy();
});

function localStorageClient(port: number) {
  return new S3Client({
    region: "ru-central1",
    endpoint: `http://127.0.0.1:${port}`,
    forcePathStyle: true,
    requestChecksumCalculation: "WHEN_REQUIRED",
    credentials: { accessKeyId: "test", secretAccessKey: "test" },
  });
}

it("прерывает начатую загрузку при ошибке чтения и возвращает исходную ошибку", async () => {
  const source = new PassThrough();
  const failure = new Error("Сбой чтения файла");
  const server = createServer((req) => {
    req.once("data", () => source.destroy(failure));
  });
  server.setTimeout(1500);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Нет порта");
  const storage = new S3FileStorage(localStorageClient(address.port), "test");
  try {
    source.write("abc");
    await expect(storage.put("boards/a/b", source, 5)).rejects.toBe(failure);
    expect(source.listenerCount("error")).toBe(0);
  } finally {
    storage.onModuleDestroy();
    server.close();
  }
});

it("загружает файл, читает диапазон и различает отсутствие объекта и отказ в доступе", async () => {
  const requests: string[] = [];
  let uploaded = "";
  const server = createServer((req, res) => {
    const path = req.url?.split("?")[0];
    requests.push(`${req.method} ${path}`);
    if (path === "/test/denied") {
      res.writeHead(403).end("<Error><Code>AccessDenied</Code></Error>");
    } else if (req.method === "PUT") {
      req.setEncoding("utf8");
      req.on("data", (chunk: string) => {
        uploaded += chunk;
      });
      req.on("end", () => res.writeHead(200).end());
    } else if (req.method === "DELETE") {
      uploaded = "";
      res.writeHead(204).end();
    } else if (!uploaded) {
      res.writeHead(404).end("<Error><Code>NoSuchKey</Code></Error>");
    } else if (req.headers.range === "bytes=1-3") {
      res.writeHead(206).end(uploaded.slice(1, 4));
    } else {
      res.end(uploaded);
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Нет порта");
  const storage = new S3FileStorage(localStorageClient(address.port), "test");
  const key = "boards/a/b";
  try {
    await storage.put(key, Readable.from([Buffer.from("abcde")]), 5);
    expect(uploaded).toBe("abcde");
    expect(await text((await storage.read(key))!)).toBe("abcde");
    expect(await text((await storage.read(key, { start: 1, end: 3 }))!)).toBe(
      "bcd",
    );
    await storage.remove(key);
    expect(await storage.read(key)).toBeNull();
    await expect(storage.read("denied")).rejects.toMatchObject({
      name: "AccessDenied",
    });
    await expect(storage.remove("denied")).rejects.toMatchObject({
      name: "AccessDenied",
    });
    expect(requests).toContain("PUT /test/boards/a/b");
    expect(requests).toContain("DELETE /test/boards/a/b");
  } finally {
    storage.onModuleDestroy();
    server.close();
  }
});

it("копирует объект внутри бакета и различает его отсутствие и отказ", async () => {
  const sources: unknown[] = [];
  const server = createServer((req, res) => {
    const source = req.headers["x-amz-copy-source"];
    sources.push([req.method, req.url?.split("?")[0], source]);
    if (source === "test/missing") {
      res.writeHead(404).end("<Error><Code>NoSuchKey</Code></Error>");
    } else if (source === "test/denied") {
      res.writeHead(403).end("<Error><Code>AccessDenied</Code></Error>");
    } else {
      res.end("<CopyObjectResult><ETag>a</ETag></CopyObjectResult>");
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Нет порта");
  const storage = new S3FileStorage(localStorageClient(address.port), "test");
  try {
    expect(await storage.copy("boards/a/b", "boards/c/d")).toBe(true);
    expect(sources).toEqual([["PUT", "/test/boards/c/d", "test/boards/a/b"]]);
    expect(await storage.copy("missing", "boards/c/d")).toBe(false);
    await expect(storage.copy("denied", "boards/c/d")).rejects.toMatchObject({
      name: "AccessDenied",
    });
  } finally {
    storage.onModuleDestroy();
    server.close();
  }
});
