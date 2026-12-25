import { Controller, Get, HttpCode, HttpStatus } from "@nestjs/common";
import { ApiNoContentResponse, ApiOperation, ApiTags } from "@nestjs/swagger";

@Controller("health")
@ApiTags("Состояние сервиса")
export class HealthController {
  @Get()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Проверить доступность API" })
  @ApiNoContentResponse({ description: "API доступен" })
  check(): void {}
}
