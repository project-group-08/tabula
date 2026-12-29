import { readFile, writeFile } from "node:fs/promises";

import {
  HttpException,
  HttpStatus,
  Injectable,
  PayloadTooLargeException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from "@nestjs/common";
import {
  BOARD_IMAGE_MAX_PIXELS,
  FILE_MAX_SIZE,
} from "@tabula/contracts/common";
import sharp from "sharp";

import type { UploadedFile } from "./files.service.js";

const MAX_SIDE = 2000;
const MAX_ACTIVE = 2;
const MAX_WAITING = 8;

// Sharp читает APNG как статичный PNG. Ищем заголовок блока, а не совпадение внутри данных.
function isAnimatedPng(source: Buffer) {
  for (let offset = 8; offset + 12 <= source.length;) {
    const type = source.toString("latin1", offset + 4, offset + 8);
    if (type === "acTL") return true;
    if (type === "IEND") break;
    offset += 12 + source.readUInt32BE(offset);
  }
  return false;
}

async function encode(source: Buffer) {
  try {
    // Только заголовок. Проверяем суммарную площадь до декодирования всех кадров.
    const meta = await sharp(source, { limitInputPixels: false }).metadata();
    const frames = meta.pages ?? 1;
    // У GIF декодер может вернуть только занятую кадрами область логического холста.
    const canvas =
      meta.format === "gif"
        ? source.readUInt16LE(6) * source.readUInt16LE(8)
        : 0;
    const framePixels = Math.max(
      canvas,
      meta.width * (meta.pageHeight ?? meta.height),
    );
    if (framePixels * frames > BOARD_IMAGE_MAX_PIXELS) {
      throw new UnprocessableEntityException(
        "Превышен лимит пикселей изображения",
      );
    }
    const image = sharp(source, {
      animated: frames > 1,
      limitInputPixels: BOARD_IMAGE_MAX_PIXELS,
      failOn: "warning",
    });
    if (frames === 1) image.autoOrient();
    return await image
      .resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 85, alphaQuality: 100 })
      .toBuffer();
  } catch (error) {
    if (error instanceof HttpException) throw error;
    throw new UnsupportedMediaTypeException("Не удалось прочитать изображение");
  }
}

@Injectable()
export class BoardImageService {
  private active = 0;
  private readonly waiting: Array<() => void> = [];

  async prepare(file: UploadedFile) {
    // В очереди остаются только пути к файлам, чтобы не держать несколько исходников в памяти.
    if (this.active >= MAX_ACTIVE) {
      if (this.waiting.length >= MAX_WAITING) {
        throw new HttpException(
          "Слишком много загрузок",
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    } else {
      this.active++;
    }
    try {
      const source = await readFile(file.path);
      if (file.mimetype === "image/png" && isAnimatedPng(source)) {
        throw new UnsupportedMediaTypeException("APNG не поддерживается");
      }
      const webp = await encode(source);
      if (webp.length > FILE_MAX_SIZE.image) {
        throw new PayloadTooLargeException(
          "Файл слишком большой после конвертации",
        );
      }
      await writeFile(file.path, webp);
      return { ...file, mimetype: "image/webp" as const, size: webp.length };
    } finally {
      const next = this.waiting.shift();
      // Передаём занятое место следующему файлу, чтобы новая загрузка не обошла очередь.
      if (next) next();
      else this.active--;
    }
  }
}
