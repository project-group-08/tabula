import { Inject, Injectable, UnauthorizedException } from "@nestjs/common";

import type { Prisma } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { createAuthToken, hashAuthToken } from "./auth-token.js";
import { SessionLinks } from "./session-links.js";

const ACCESS_TTL = 15 * 60_000;
const REFRESH_TTL = 30 * 24 * 60 * 60_000;

function refreshFamily(refreshToken: string) {
  return refreshToken.slice(0, 43);
}

function issueCredentials(now: Date, family: string) {
  const accessToken = createAuthToken();
  const refreshToken = `${family}.${createAuthToken()}`;
  const accessExpiresAt = new Date(now.getTime() + ACCESS_TTL);
  const refreshExpiresAt = new Date(now.getTime() + REFRESH_TTL);

  return {
    cookies: { accessToken, refreshToken, accessExpiresAt, refreshExpiresAt },
    data: {
      access_token_hash: hashAuthToken(accessToken),
      refresh_token_hash: hashAuthToken(refreshToken),
      access_expires_at: accessExpiresAt,
      refresh_expires_at: refreshExpiresAt,
    },
  };
}

export type SessionCredentials = ReturnType<typeof issueCredentials>["cookies"];

@Injectable()
export class SessionService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SessionLinks) private readonly links: SessionLinks,
  ) {}

  async create(tx: Prisma.TransactionClient, userId: number, now: Date) {
    const family = createAuthToken();
    const { cookies, data } = issueCredentials(now, family);
    await tx.session.create({
      data: {
        user_id: userId,
        refresh_family_hash: hashAuthToken(family),
        ...data,
      },
    });
    return cookies;
  }

  async refresh(refreshToken: string | undefined): Promise<SessionCredentials> {
    if (!refreshToken) {
      throw new UnauthorizedException("Сессия истекла");
    }

    const now = new Date();
    const { cookies, data } = issueCredentials(
      now,
      refreshFamily(refreshToken),
    );
    const [session] = await this.prisma.session.updateManyAndReturn({
      select: { id: true },
      where: {
        refresh_token_hash: hashAuthToken(refreshToken),
        refresh_expires_at: { gt: now },
        revoked_at: null,
      },
      data,
    });

    if (!session) {
      throw new UnauthorizedException("Сессия истекла");
    }
    await this.links.expire(session.id, cookies.refreshExpiresAt);
    return cookies;
  }

  async requireUser(accessToken: string | undefined) {
    return (await this.requireSession(accessToken)).user;
  }

  // Для долгих подключений (сокеты): id сессии не меняется при обновлении токенов,
  // поэтому по нему можно позже проверить, что из сессии не вышли.
  async requireSession(accessToken: string | undefined) {
    if (!accessToken) {
      throw new UnauthorizedException("Сессия истекла");
    }

    const session = await this.prisma.session.findUnique({
      where: {
        access_token_hash: hashAuthToken(accessToken),
        access_expires_at: { gt: new Date() },
        refresh_expires_at: { gt: new Date() },
        revoked_at: null,
      },
      select: {
        id: true,
        refresh_expires_at: true,
        user: { select: { id: true, username: true, email: true } },
      },
    });

    if (!session) {
      throw new UnauthorizedException("Сессия истекла");
    }

    return session;
  }

  // Сессия жива, пока её не отозвали и можно обновить токены.
  async activeUntil(sessionId: bigint) {
    const session = await this.prisma.session.findFirst({
      where: {
        id: sessionId,
        revoked_at: null,
        refresh_expires_at: { gt: new Date() },
      },
      select: { refresh_expires_at: true },
    });
    return session?.refresh_expires_at ?? null;
  }

  async revoke(
    accessToken: string | undefined,
    refreshToken: string | undefined,
  ) {
    const credentials: Prisma.SessionWhereInput[] = [];
    if (refreshToken) {
      credentials.push({
        refresh_family_hash: hashAuthToken(refreshFamily(refreshToken)),
      });
    }
    if (accessToken) {
      credentials.push({ access_token_hash: hashAuthToken(accessToken) });
    }

    if (credentials.length > 0) {
      const sessions = await this.prisma.session.updateManyAndReturn({
        select: { id: true },
        where: { revoked_at: null, OR: credentials },
        data: { revoked_at: new Date() },
      });
      await Promise.all(
        sessions.map(({ id }) => this.links.expire(id, new Date(0))),
      );
    }
  }
}
