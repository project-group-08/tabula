import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createAdapter } from "@socket.io/redis-streams-adapter";
import {
  BoardVersionRestoredSchema,
  type BoardVersionRestored,
} from "@tabula/contracts/ws";
import { Redis } from "ioredis";
import type { Server } from "socket.io";
import { z } from "zod";

const STREAM_MAX_LENGTH = 1000;
const CONTROL_STREAM = "tabula:board-control";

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
export class BoardCluster implements OnApplicationShutdown, OnModuleInit {
  private readonly instance = randomUUID();
  private reader?: Redis;
  onRestore?: (message: BoardVersionRestored) => void;
  onRecheck?: (boardId: string) => Promise<void>;
  constructor(@Inject(BOARD_REDIS) private readonly redis: Redis | null) {}

  get enabled() {
    return this.redis !== null;
  }

  // serverSideEmit использует Pub/Sub даже в redis-streams-adapter.
  // У каждого API свой курсор: после переподключения он дочитает пропущенное.
  async onModuleInit() {
    if (!this.redis) return;
    const [last] = await this.redis.xrevrange(
      CONTROL_STREAM,
      "+",
      "-",
      "COUNT",
      1,
    );
    this.reader = this.redis.duplicate({ lazyConnect: true });
    this.reader.on("error", () =>
      Logger.warn("Недоступен поток событий доски", BoardCluster.name),
    );
    await this.reader.connect();
    void this.read(this.reader, last?.[0] ?? "0-0");
  }

  publishControl(message: BoardVersionRestored | string) {
    const kind = typeof message === "string" ? "recheck" : "restore";
    void this.redis
      ?.xadd(
        CONTROL_STREAM,
        "MAXLEN",
        "~",
        STREAM_MAX_LENGTH,
        "*",
        "source",
        this.instance,
        kind,
        JSON.stringify(message),
      )
      .catch(() =>
        Logger.warn(
          "Не удалось записать событие доски в Redis",
          BoardCluster.name,
        ),
      );
  }

  private async read(reader: Redis, offset: string) {
    while (this.reader === reader) {
      try {
        const result = await reader.xread(
          "BLOCK",
          5000,
          "STREAMS",
          CONTROL_STREAM,
          offset,
        );
        for (const [id, fields] of result?.[0]?.[1] ?? []) {
          offset = id;
          if (fields[1] === this.instance || !fields[3]) continue;
          const payload: unknown = JSON.parse(fields[3]);
          if (fields[2] === "restore")
            this.onRestore?.(BoardVersionRestoredSchema.parse(payload));
          if (fields[2] === "recheck")
            await this.onRecheck?.(z.uuid().parse(payload));
        }
      } catch {
        if (this.reader !== reader) return;
        Logger.warn("Повторное чтение потока событий доски", BoardCluster.name);
        await delay(250);
      }
    }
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
    this.reader?.disconnect();
    this.reader = undefined;
    await this.redis?.quit().catch(() => undefined);
  }
}
