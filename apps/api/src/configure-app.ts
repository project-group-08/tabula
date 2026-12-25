import { ConfigService } from "@nestjs/config";
import type { NestExpressApplication } from "@nestjs/platform-express";

import { setupSwagger } from "./common/swagger.js";

export function configureApp(app: NestExpressApplication) {
  const config = app.get(ConfigService);
  const trustedProxy = config.get<string>("TRUSTED_PROXY");
  if (trustedProxy) {
    app.set("trust proxy", trustedProxy);
  }

  app.setGlobalPrefix("api");
  setupSwagger(app);
}
