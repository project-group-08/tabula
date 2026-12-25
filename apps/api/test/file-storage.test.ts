import { createReadStream, unlinkSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { text } from "node:stream/consumers";

import { ConfigService } from "@nestjs/config";
import { expect, it, vi } from "vitest";

import { LocalFileStorage } from "../src/modules/files/file-storage.js";

vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return {
    ...fs,
    createReadStream: vi.fn<typeof fs.createReadStream>(fs.createReadStream),
  };
});

it("возвращает null, если файл удалён между проверкой и открытием", async () => {
  const root = await mkdtemp(join(tmpdir(), "tabula-storage-test-"));
  const storage = new LocalFileStorage(
    new ConfigService({ FILE_STORAGE_DIR: root }),
  );
  try {
    await writeFile(join(root, "avatar"), "old");
    vi.mocked(createReadStream).mockImplementationOnce((path, options) => {
      unlinkSync(path);
      return createReadStream(path, options);
    });
    const stream = await storage.read("avatar");
    if (stream) await text(stream);
    expect(stream).toBeNull();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("читает диапазон из открытого файла после его удаления", async () => {
  const root = await mkdtemp(join(tmpdir(), "tabula-storage-test-"));
  const storage = new LocalFileStorage(
    new ConfigService({ FILE_STORAGE_DIR: root }),
  );
  try {
    await writeFile(join(root, "avatar"), "abcdef");
    const stream = await storage.read("avatar", { start: 1, end: 3 });
    if (!stream) throw new Error("Файл не открылся");
    await storage.remove("avatar");
    expect(await text(stream)).toBe("bcd");
    expect(await storage.read("avatar")).toBeNull();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("закрывает входной поток, если папку для файла не создать", async () => {
  const root = await mkdtemp(join(tmpdir(), "tabula-storage-test-"));
  try {
    await writeFile(join(root, "boards"), "");
    const storage = new LocalFileStorage(
      new ConfigService({ FILE_STORAGE_DIR: root }),
    );
    const source = Readable.from(["данные"]);

    await expect(storage.put("boards/a/b", source)).rejects.toMatchObject({
      code: "ENOTDIR",
    });
    expect(source.destroyed).toBe(true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("с пустым FILE_STORAGE_DIR пишет во временную папку", async () => {
  const key = `test-${crypto.randomUUID()}`;
  const storage = new LocalFileStorage(
    new ConfigService({ FILE_STORAGE_DIR: "" }),
  );
  try {
    await storage.put(key, Readable.from(["данные"]));

    expect(await readFile(join(tmpdir(), "tabula-files", key), "utf8")).toBe(
      "данные",
    );
  } finally {
    await storage.remove(key);
  }
});
