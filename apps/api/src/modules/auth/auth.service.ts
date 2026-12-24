import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  UnauthorizedException,
  ServiceUnavailableException,
  Logger,
} from "@nestjs/common";
import type { AuthSession } from "@tabula/contracts/http/auth";

import { PrismaService } from "../../prisma/prisma.service.js";
import { AuthEmailQueue } from "./auth-email.queue.js";
import { createAuthToken, hashAuthToken } from "./auth-token.js";
import type { SessionUser } from "./session-request.js";
import { SessionService } from "./session.service.js";

const EMAIL_LINK_TTL = 15 * 60_000;
const EMAIL_LINK_COOLDOWN = 60_000;
const PERSONAL_WORKSPACE_NAME = "Личное пространство";

function profile(
  user: Pick<SessionUser, "id" | "username" | "email">,
): AuthSession {
  return {
    email: user.email,
    username: user.username,
    needsProfile: user.username === null,
    userId: user.id,
  };
}

@Injectable()
export class AuthService {
  private readonly emailLinkCooldowns = new Set<string>();

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuthEmailQueue) private readonly queue: AuthEmailQueue,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}

  async requestEmailLink(email: string): Promise<void> {
    const normalizedEmail = email.toLowerCase();
    if (this.emailLinkCooldowns.has(normalizedEmail)) {
      throw new HttpException(
        "Подождите перед повторной отправкой ссылки",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const token = createAuthToken();
    const tokenHash = hashAuthToken(token);
    const expiresAt = new Date(Date.now() + EMAIL_LINK_TTL);
    this.emailLinkCooldowns.add(normalizedEmail);
    try {
      await this.prisma.emailVerificationToken.create({
        data: {
          email: normalizedEmail,
          token_hash: tokenHash,
          expires_at: expiresAt,
        },
      });
      try {
        await this.queue.enqueue({
          email: normalizedEmail,
          token,
          expiresAt: expiresAt.toISOString(),
        });
      } catch {
        await this.prisma.emailVerificationToken
          .updateMany({
            where: { token_hash: tokenHash, used_at: null },
            data: { revoked_at: new Date() },
          })
          .catch(() =>
            Logger.error("Не удалось отозвать ссылку после ошибки очереди"),
          );
        throw new ServiceUnavailableException(
          "Не удалось поставить письмо в очередь",
        );
      }
    } catch (error) {
      this.emailLinkCooldowns.delete(normalizedEmail);
      throw error;
    }
    setTimeout(
      () => this.emailLinkCooldowns.delete(normalizedEmail),
      EMAIL_LINK_COOLDOWN,
    ).unref();
  }

  verifyEmailLink(token: string) {
    const hash = hashAuthToken(token);

    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const [verification] =
        await tx.emailVerificationToken.updateManyAndReturn({
          where: {
            token_hash: hash,
            used_at: null,
            revoked_at: null,
            expires_at: { gt: now },
          },
          data: { used_at: now },
          select: { email: true },
        });

      if (!verification) {
        throw new UnauthorizedException("Ссылка недействительна или истекла");
      }

      const { email } = verification;
      const user = await tx.user.upsert({
        where: { email },
        create: { email, email_verified_at: now },
        update: { email },
        select: { id: true, username: true, email: true },
      });
      await tx.user.updateMany({
        where: { id: user.id, email_verified_at: null },
        data: { email_verified_at: now, updated_at: now },
      });
      await tx.userProfile.upsert({
        where: { user_id: user.id },
        create: { user_id: user.id },
        update: {},
        select: { user_id: true },
      });
      await tx.workspace.upsert({
        where: { personal_user_id: user.id },
        create: {
          name: PERSONAL_WORKSPACE_NAME,
          created_by: user.id,
          personal_user_id: user.id,
          members: { create: { user_id: user.id, role: "owner" } },
        },
        update: {},
        select: { id: true },
      });

      const credentials = await this.sessions.create(tx, user.id, now);
      return { profile: profile(user), credentials };
    });
  }

  getProfile(user: SessionUser): AuthSession {
    return profile(user);
  }

  async updateProfile(
    user: SessionUser,
    username: string,
  ): Promise<AuthSession> {
    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: { username, updated_at: new Date() },
      select: { id: true, username: true, email: true },
    });
    return profile(updated);
  }
}
