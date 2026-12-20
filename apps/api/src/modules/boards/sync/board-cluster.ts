import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createAdapter } from "@socket.io/redis-streams-adapter";
import { Redis } from "ioredis";
import type { Server } from "socket.io";

const STREAM_MAX_LENGTH = 1000;

export const BOARD_REDIS = Symbol("BOARD_REDIS");

export async function connectBoardRedis(config: ConfigService) {
  const url = config.get<string>("REDIS_URL");

  if (!url) {
    return null;
  }

  const redis = new Redis(url, { lazyConnect: true });
  redis.on("error", (error: Error) => {
    Logger.warn(`Redis недоступен: ${error.message}`, BoardCluster.name);
  });
  await redis.connect();
  return redis;
}

@Injectable()
export class BoardCluster implements OnApplicationShutdown {
  constructor(@Inject(BOARD_REDIS) private readonly redis: Redis | null) {}

  get enabled() {
    return this.redis !== null;
  }

  attach(server: Server) {
    if (this.redis) {
      server.adapter(
        createAdapter(this.redis, {
          streamName: "tabula:socket.io",
          channelPrefix: "tabula:socket.io",
          maxLen: STREAM_MAX_LENGTH,
        }),
      );
    }
  }

  async onApplicationShutdown() {
    await this.redis?.quit().catch(() => undefined);
  }
}
