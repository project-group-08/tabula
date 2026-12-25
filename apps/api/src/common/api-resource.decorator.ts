import { applyDecorators, HttpStatus } from "@nestjs/common";
import {
  ApiBody,
  ApiConsumes,
  ApiCookieAuth,
  ApiParam,
  ApiTags,
} from "@nestjs/swagger";

import { ACCESS_COOKIE } from "../modules/auth/session-cookies.js";
import { ApiErrorResponse } from "./api-error-response.decorator.js";

export function ApiSessionResource(tag: string) {
  return applyDecorators(
    ApiTags(tag),
    ApiCookieAuth(ACCESS_COOKIE),
    ApiErrorResponse(HttpStatus.UNAUTHORIZED, "Требуется активная сессия"),
  );
}

export function ApiUuidParam(name: string) {
  return ApiParam({ name, schema: { type: "string", format: "uuid" } });
}

// @ApiProduces применил бы форматы файла и к JSON-ответам об ошибках.
export function binaryContent(...types: string[]) {
  const media = { schema: { type: "string", format: "binary" } };
  return Object.fromEntries(types.map((type) => [type, media]));
}

// BoardAccessGuard читает boardId до вызова обработчика, поэтому Swagger не видит его через @Param.
export function ApiBoardResource(tag: string) {
  return applyDecorators(
    ApiSessionResource(tag),
    ApiUuidParam("boardId"),
    ApiErrorResponse(HttpStatus.NOT_FOUND, "Доска или ресурс недоступны"),
  );
}

export function ApiFileUpload() {
  return applyDecorators(
    ApiConsumes("multipart/form-data"),
    ApiBody({
      schema: {
        type: "object",
        required: ["file"],
        properties: { file: { type: "string", format: "binary" } },
      },
    }),
    ApiErrorResponse(
      HttpStatus.BAD_REQUEST,
      "Некорректный запрос или отсутствует файл",
    ),
    ApiErrorResponse(
      HttpStatus.FORBIDDEN,
      "Нет прав на загрузку или недопустимый источник",
    ),
    ApiErrorResponse(HttpStatus.PAYLOAD_TOO_LARGE, "Превышен размер файла"),
    ApiErrorResponse(
      HttpStatus.UNSUPPORTED_MEDIA_TYPE,
      "Неподдерживаемый формат файла",
    ),
    ApiErrorResponse(HttpStatus.TOO_MANY_REQUESTS, "Слишком много загрузок"),
  );
}
