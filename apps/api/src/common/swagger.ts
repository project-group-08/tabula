import type { INestApplication } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { z } from "zod";

import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
} from "../modules/auth/session-cookies.js";

export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle("Tabula API")
    .addCookieAuth(
      ACCESS_COOKIE,
      { type: "apiKey", description: "Cookie активной сессии" },
      ACCESS_COOKIE,
    )
    .addCookieAuth(
      REFRESH_COOKIE,
      { type: "apiKey", description: "Cookie для обновления сессии" },
      REFRESH_COOKIE,
    )
    .build();

  SwaggerModule.setup(
    "docs",
    app,
    () =>
      SwaggerModule.createDocument(app, config, {
        standardSchemaConverter: (schema, { schemaType }) => {
          if (schema instanceof z.ZodType) {
            return {
              schema: z.toJSONSchema(schema, {
                target: "openapi-3.0",
                io: schemaType,
              }),
            };
          }
        },
      }),
    {
      useGlobalPrefix: true,
      jsonDocumentUrl: "openapi.json",
      raw: ["json"],
    },
  );
}
