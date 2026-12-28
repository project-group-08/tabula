import { z } from "zod";

export const HttpErrorResponseSchema = z.object({
  statusCode: z.int(),
  message: z.union([z.string(), z.array(z.string())]),
  error: z.string().optional(),
});
