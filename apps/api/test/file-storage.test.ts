import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";

import { ConfigService } from "@nestjs/config";
import { expect, it } from "vitest";

import { LocalFileStorage } from "../src/modules/files/file-storage.js";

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
