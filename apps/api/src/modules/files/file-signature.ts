import { open } from "node:fs/promises";

import type { FileMime } from "@tabula/contracts/http/files";

const HEAD_BYTES = 16;

type Signature = (head: Uint8Array) => boolean;

const startsWith =
  (bytes: readonly number[], offset = 0): Signature =>
  (head) =>
    bytes.every((byte, index) => head[offset + index] === byte);

const text = (value: string, offset = 0) =>
  startsWith(
    Array.from(value, (char) => char.charCodeAt(0)),
    offset,
  );

const anyOf =
  (...signatures: Signature[]): Signature =>
  (head) =>
    signatures.some((signature) => signature(head));

const allOf =
  (...signatures: Signature[]): Signature =>
  (head) =>
    signatures.every((signature) => signature(head));

const mpegFrame: Signature = (head) =>
  head[0] === 0xff && ((head[1] ?? 0) & 0xe0) === 0xe0;

const SIGNATURES: Record<FileMime, Signature> = {
  "image/png": startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  "image/jpeg": startsWith([0xff, 0xd8, 0xff]),
  "image/gif": anyOf(text("GIF87a"), text("GIF89a")),
  "image/webp": allOf(text("RIFF"), text("WEBP", 8)),
  "audio/mpeg": anyOf(text("ID3"), mpegFrame),
  "audio/mp4": text("ftyp", 4),
  "audio/ogg": text("OggS"),
  "audio/wav": allOf(text("RIFF"), text("WAVE", 8)),
  "audio/webm": startsWith([0x1a, 0x45, 0xdf, 0xa3]),
};

export async function matchesSignature(
  path: string,
  mime: FileMime,
): Promise<boolean> {
  const file = await open(path, "r");
  try {
    const head = new Uint8Array(HEAD_BYTES);
    const { bytesRead } = await file.read(head, 0, HEAD_BYTES, 0);
    return SIGNATURES[mime](head.subarray(0, bytesRead));
  } finally {
    await file.close();
  }
}
