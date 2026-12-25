import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";

import { AppModule } from "./app.module.js";
import { configureApp } from "./configure-app.js";

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  configureApp(app);
  app.enableShutdownHooks();

  const host = "0.0.0.0";

  await app.listen(4000, host);
}

bootstrap().catch(() => {
  Logger.error("Ошибка запуска API", "Bootstrap");
  process.exitCode = 1;
});
