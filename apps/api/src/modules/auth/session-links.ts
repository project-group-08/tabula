import { randomUUID } from "node:crypto";

import {
  HttpException,
  Inject,
  Injectable,
  ServiceUnavailableException,
  type OnModuleDestroy,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Redis } from "ioredis";

// Индекс одной сессии позволяет продлить или удалить все её привязки без SCAN.
const bind = `
local expiry = math.max(tonumber(ARGV[2]), redis.call('PEXPIRETIME',KEYS[1]))
redis.call('SADD',KEYS[1],KEYS[2])
redis.call('PEXPIREAT',KEYS[1],expiry)
redis.call('SET',KEYS[2],ARGV[1],'PXAT',expiry)
return redis.call('EXISTS',KEYS[2])`;
const renew = `
local expiry = tonumber(ARGV[1])
for _, key in ipairs(redis.call('SMEMBERS',KEYS[1])) do
  redis.call('PEXPIREAT',key,expiry)
end
return redis.call('PEXPIREAT',KEYS[1],expiry)`;

// Скользящее окно. Пачка расходует столько мест, сколько в ней уникальных адресов.
const consume = `
local t = redis.call('TIME')
local now = t[1]*1000 + math.floor(t[2]/1000)
local ttl, amount = tonumber(ARGV[1]), tonumber(ARGV[2])
redis.call('ZREMRANGEBYSCORE',KEYS[1],'-inf',now-ttl)
if redis.call('ZCARD',KEYS[1])+amount > tonumber(ARGV[3]) then return 0 end
for i=1,amount do redis.call('ZADD',KEYS[1],now,ARGV[4]..':'..i) end
redis.call('PEXPIRE',KEYS[1],ttl)
return 1`;

@Injectable()
export class SessionLinks implements OnModuleDestroy {
  private readonly redis?: Redis;
  constructor(@Inject(ConfigService) config: ConfigService) {
    const url = config.get<string>("REDIS_URL");
    if (url) {
      this.redis = new Redis(url, {
        maxRetriesPerRequest: 1,
        commandTimeout: 2000,
        connectTimeout: 2000,
        enableOfflineQueue: false,
      });
      this.redis.on("error", () => undefined);
    }
  }
  onModuleDestroy() {
    this.redis?.disconnect();
  }

  async get(sessionId: string, boardId: string) {
    return (
      this.redis
        ?.get(`board-access:${sessionId}:${boardId}`)
        .catch(() => null) ?? null
    );
  }
  async save(id: bigint, boardId: string, linkId: string, until: Date) {
    const saved = await this.redis
      ?.eval(
        bind,
        2,
        `session-boards:${id}`,
        `board-access:${id}:${boardId}`,
        linkId,
        until.getTime(),
      )
      .catch(() => null);
    if (saved !== 1)
      throw new ServiceUnavailableException("Не удалось сохранить доступ");
  }
  async expire(id: bigint, until: Date) {
    // При сбое авторизация по-прежнему проверяет отзыв в PostgreSQL.
    await this.redis
      ?.eval(renew, 1, `session-boards:${id}`, until.getTime())
      .catch(() => undefined);
  }
  async limit(id: number, scope: string, max: number, count = 1, ttl = 60000) {
    const ok = await this.redis
      ?.eval(
        consume,
        1,
        `invites:${scope}:${id}`,
        ttl,
        count,
        max,
        randomUUID(),
      )
      .catch(() => null);
    if (ok === 0) throw new HttpException("Слишком много запросов", 429);
    if (ok !== 1)
      throw new ServiceUnavailableException("Лимиты временно недоступны");
  }
}
