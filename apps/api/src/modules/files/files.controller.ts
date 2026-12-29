import type { ServerResponse } from "node:http";
import { tmpdir } from "node:os";

import {
  BadRequestException,
  Controller,
  Get,
  Headers,
  HttpException,
  HttpStatus,
  Inject,
  Param,
  Post,
  Res,
  StandardSchemaValidationPipe,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
} from "@nestjs/swagger";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import {
  BOARD_EDIT_ROLES,
  BOARD_IMAGE_MAX_PIXELS,
  FILE_MAX_SIZE,
  FILE_MIME_TYPES,
  FileIdSchema,
} from "@tabula/contracts/common";
import { BoardFileSchema } from "@tabula/contracts/http/files";

import { ApiErrorResponse } from "../../common/api-error-response.decorator.js";
import {
  ApiBoardResource,
  ApiFileUpload,
  binaryContent,
} from "../../common/api-resource.decorator.js";
import { userThrottle } from "../../common/user-throttle.js";
import { AuthOriginGuard } from "../auth/auth-request.guard.js";
import { SessionGuard } from "../auth/session.guard.js";
import {
  BoardAccessGuard,
  BoardRoles,
  CurrentBoard,
} from "../boards/access/board-access.guard.js";
import type { BoardAccess } from "../boards/boards.service.js";
import {
  FilesService,
  type UploadedFile as UploadedFileData,
} from "./files.service.js";

@Controller("boards/:boardId/files")
@ApiBoardResource("Файлы доски")
export class FilesController {
  constructor(@Inject(FilesService) private readonly files: FilesService) {}

  @Post()
  @ApiOperation({
    summary: "Загрузить вложение",
    description: `JPEG, PNG, GIF и WebP сохраняются в WebP с качеством 85% без обрезки и увеличения, до 2000 × 2000 пикселей. Лимит исходника — ${BOARD_IMAGE_MAX_PIXELS} пикселей суммарно по всем кадрам. Анимация GIF и WebP сохраняется. APNG не поддерживается. Имя остаётся исходным, тип и размер относятся к сохранённому файлу. Аудио сохраняется без изменений.`,
  })
  @ApiErrorResponse(
    HttpStatus.UNPROCESSABLE_ENTITY,
    "Превышен лимит пикселей изображения",
  )
  @ApiFileUpload()
  @UseGuards(AuthOriginGuard, SessionGuard, ThrottlerGuard, BoardAccessGuard)
  @Throttle(userThrottle(30))
  @BoardRoles(BOARD_EDIT_ROLES)
  @UseInterceptors(
    FileInterceptor("file", {
      dest: tmpdir(),
      defParamCharset: "utf8",
      limits: {
        fileSize: Math.max(FILE_MAX_SIZE.image, FILE_MAX_SIZE.audio),
        files: 1,
        fields: 0,
      },
    }),
  )
  @ApiCreatedResponse({ standardSchema: BoardFileSchema })
  upload(
    @CurrentBoard() access: BoardAccess,
    @UploadedFile() file: UploadedFileData | undefined,
  ) {
    if (!file) {
      throw new BadRequestException("Нет файла в поле file");
    }
    return this.files.upload(access, file);
  }

  @Get(":fileId")
  @ApiOperation({ summary: "Получить файл или диапазон байтов" })
  @ApiHeader({ name: "Range", required: false, example: "bytes=0-1023" })
  @ApiOkResponse({
    content: binaryContent(...FILE_MIME_TYPES.image, ...FILE_MIME_TYPES.audio),
  })
  @ApiResponse({
    status: 206,
    content: binaryContent(...FILE_MIME_TYPES.image, ...FILE_MIME_TYPES.audio),
    description: "Часть файла",
  })
  @ApiResponse({ status: 304, description: "Файл не изменился" })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, "Некорректные параметры запроса")
  @ApiErrorResponse(
    HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE,
    "Диапазон за пределами файла",
  )
  @UseGuards(SessionGuard, BoardAccessGuard)
  async read(
    @CurrentBoard() access: BoardAccess,
    @Param("fileId", {
      schema: FileIdSchema,
      pipes: [StandardSchemaValidationPipe],
    })
    fileId: string,
    @Headers("range") rangeHeader: string | undefined,
    @Headers("if-none-match") ifNoneMatch: string | undefined,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const result = await this.files.read(
      access,
      fileId,
      rangeHeader,
      ifNoneMatch,
    );

    response.setHeader("Accept-Ranges", "bytes");
    if (result.range === "unsatisfiable") {
      response.setHeader("Content-Range", `bytes */${result.file.size}`);
      throw new HttpException(
        "Запрошенная часть файла за его концом",
        HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE,
      );
    }

    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; sandbox",
    );
    response.setHeader("Cache-Control", "private, no-cache");
    response.setHeader("ETag", `"${result.file.id}"`);
    if (!result.stream) {
      response.statusCode = HttpStatus.NOT_MODIFIED;
      return;
    }
    const { file, range, stream } = result;

    if (range) {
      response.statusCode = HttpStatus.PARTIAL_CONTENT;
      response.setHeader(
        "Content-Range",
        `bytes ${range.start}-${range.end}/${file.size}`,
      );
    }

    return new StreamableFile(stream, {
      type: file.mime,
      length: range ? range.end - range.start + 1 : file.size,
      disposition: "inline",
    });
  }
}
