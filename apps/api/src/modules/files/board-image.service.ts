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
import sharp, { type WebpOptions } from "sharp";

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
    const height = meta.pageHeight ?? meta.height;
    const canvasWidth =
      meta.format === "gif"
        ? Math.max(meta.width, source.readUInt16LE(6))
        : meta.width;
    const canvasHeight =
      meta.format === "gif" ? Math.max(height, source.readUInt16LE(8)) : height;
    if (canvasWidth * canvasHeight * frames > BOARD_IMAGE_MAX_PIXELS) {
      throw new UnprocessableEntityException(
        "Превышен лимит пикселей изображения",
      );
    }
    const options = {
      animated: frames > 1,
      limitInputPixels: BOARD_IMAGE_MAX_PIXELS,
      failOn: "warning",
    } as const;
    let image = sharp(source, options);
    const webp: WebpOptions = { quality: 85, alphaQuality: 100 };
    if (canvasWidth > meta.width || canvasHeight > height) {
      // В одном конвейере Sharp выполняет extend после resize. Сначала
      // восстанавливаем холст каждого кадра, затем масштабируем его целиком.
      const background =
        !meta.hasAlpha && meta.background && "r" in meta.background
          ? meta.background
          : "transparent";
      const { data, info } = await image
        .extend({
          right: canvasWidth - meta.width,
          bottom: canvasHeight - height,
          background,
        })
        .raw()
        .toBuffer({ resolveWithObject: true });
      image = sharp(data, {
        ...options,
        raw: {
          width: info.width,
          height: info.height,
          channels: info.channels,
          pageHeight: canvasHeight,
        },
      });
      // В сырых пикселях не остаётся информации о времени показа кадров.
      webp.delay = meta.delay;
      webp.loop = meta.loop;
    }
    if (frames === 1) image.autoOrient();
    return await image
      .resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true })
      .webp(webp)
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
