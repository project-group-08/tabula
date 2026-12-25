import type { HttpStatus } from "@nestjs/common";
import { ApiResponse } from "@nestjs/swagger";
import { HttpErrorResponseSchema } from "@tabula/contracts/http/errors";

export function ApiErrorResponse(status: HttpStatus, description: string) {
  return ApiResponse({
    status,
    description,
    standardSchema: HttpErrorResponseSchema,
  });
}
