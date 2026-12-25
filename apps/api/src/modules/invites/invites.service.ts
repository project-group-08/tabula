import {
  ConflictException,
  ForbiddenException,
  GoneException,
  HttpException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  INVITE_HOURLY_MAX,
  INVITE_MINUTE_MAX,
  InviteRoleSchema,
  type CreateInvites,
  type InviteResult,
  type InviteResults,
  type InviteList,
  type InvitePreview,
  type InviteAccepted,
  type InviteRole,
} from "@tabula/contracts/http/invites";

import { toUserSummary } from "../../common/user-summary.js";
import type { Invitation } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { AuthEmailQueue } from "../auth/auth-email.queue.js";
import { createAuthToken, hashAuthToken } from "../auth/auth-token.js";
import { SessionLinks } from "../auth/session-links.js";
import type { SessionUser } from "../auth/session-request.js";
import { BoardAccessNotifier } from "../boards/access/board-access.notifier.js";
import {
  InviteAccess,
  missing,
  scope,
  targetOf,
  type Resource,
  type Target,
  type Tx,
} from "./invite-access.js";
import { ShareLinksService } from "./share-links.service.js";

const hour = 3600000;
const pending = { accepted_at: null, revoked_at: null };
const withAuthor = {
  creator: { select: { id: true, username: true } },
} as const;
class MailUnavailable extends ServiceUnavailableException {
  constructor() {
    super("Не удалось поставить письмо в очередь");
  }
}
function active(row: Invitation) {
  if (row.accepted_at) throw new ConflictException("Приглашение уже принято");
  if (row.revoked_at || row.expires_at.getTime() <= Date.now())
    throw new GoneException("Приглашение недействительно");
}

@Injectable()
export class InvitesService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(InviteAccess) private readonly access: InviteAccess,
    @Inject(AuthEmailQueue) private readonly queue: AuthEmailQueue,
    @Inject(SessionLinks) private readonly limits: SessionLinks,
    @Inject(ShareLinksService) private readonly links: ShareLinksService,
    @Inject(BoardAccessNotifier) private readonly notifier: BoardAccessNotifier,
  ) {}

  async create(
    user: SessionUser,
    target: Target,
    body: CreateInvites,
  ): Promise<InviteResults> {
    const emails = [
      ...new Set(body.emails.map((email) => email.toLowerCase())),
    ];
    await this.limits.limit(
      user.id,
      "mail",
      INVITE_HOURLY_MAX,
      emails.length,
      hour,
    );
    const results: InviteResult[] = [];
    for (const email of emails) {
      try {
        results.push(
          await this.db.$transaction(
            async (tx): Promise<InviteResult> => {
              const r = await this.access.resource(tx, target);
              await this.access.lockAuthor(tx, r, user.id);
              await this.access.require(tx, r, user.id, "invite");
              if (email === user.email.toLowerCase())
                return { email, status: "self" };
              if (await this.alreadyMember(tx, r, email, body.role))
                return { email, status: "already_member" };
              const old = await tx.invitation.findFirst({
                where: { ...scope(r), ...pending, email },
              });
              if (old) {
                if (
                  old.expires_at.getTime() > Date.now() &&
                  (await this.validAuthor(tx, r, old))
                )
                  return { email, status: "duplicate" };
                await tx.invitation.update({
                  where: { id: old.id },
                  data: { revoked_at: new Date() },
                });
              }
              const inviteId = await this.send(
                tx,
                r,
                email,
                body.role,
                user.id,
              );
              return { email, status: "invited", inviteId };
            },
            { timeout: 12000 },
          ),
        );
      } catch (error) {
        if (!(error instanceof MailUnavailable)) throw error;
        results.push({ email, status: "queue_failed" });
      }
    }
    return { results };
  }

  private async alreadyMember(
    tx: Tx,
    r: Resource,
    email: string,
    role: InviteRole,
  ) {
    const user = await tx.user.findUnique({
      where: { email },
      select: { id: true },
    });
    return user && this.access.member(tx, r, user.id, role);
  }
  private async validAuthor(tx: Tx, r: Resource, row: Invitation) {
    return (await this.access.permissions(tx, r, row.created_by))?.invite;
  }
  private async send(
    tx: Tx,
    r: Resource,
    email: string,
    role: InviteRole,
    created_by: number,
    previous?: Invitation,
  ) {
    const inviteToken = createAuthToken();
    const last_sent_at = new Date();
    const expires_at = new Date(last_sent_at.getTime() + 7 * 24 * hour);
    const data = {
      last_sent_at,
      expires_at,
      token_hash: hashAuthToken(inviteToken),
    };
    const row = previous
      ? await tx.invitation.update({
          where: {
            id: previous.id,
            token_hash: previous.token_hash,
            ...pending,
          },
          data,
        })
      : await tx.invitation.create({
          data: { ...scope(r), email, role, created_by, ...data },
        });
    // Отказ очереди откатывает и новый хеш, и срок. После успешной постановки
    // возможен сбой коммита: тогда письмо не предоставит доступ.
    try {
      await this.queue.invite({
        email,
        inviteToken,
        expiresAt: expires_at.toISOString(),
        target: r.target,
        name: r.name,
      });
    } catch {
      throw new MailUnavailable();
    }
    return row.id;
  }

  list(userId: number, target: Target): Promise<InviteList> {
    return this.db.$transaction(async (tx) => {
      const r = await this.access.resource(tx, target);
      const rights = await this.access.require(tx, r, userId, "list");
      const rows = await tx.invitation.findMany({
        where: {
          ...scope(r),
          ...pending,
          ...(rights.manage ? {} : { created_by: userId }),
          expires_at: { gt: new Date() },
        },
        include: withAuthor,
        orderBy: { created_at: "desc" },
      });
      const items: InviteList["items"] = [];
      if (!rows.length) return { items };
      const visible = await this.access.visible(tx, r, rows);
      for (const row of rows) {
        if (!visible(row)) continue;
        const role = InviteRoleSchema.parse(row.role);
        items.push({
          id: row.id,
          email: row.email,
          role,
          invitedBy: toUserSummary(row.creator),
          createdAt: row.created_at.toISOString(),
          expiresAt: row.expires_at.toISOString(),
        });
      }
      return { items };
    });
  }

  async change(userId: number, id: string, action: "revoke" | "resend") {
    return this.db.$transaction(
      async (tx) => {
        const initial = await tx.invitation.findUnique({ where: { id } });
        if (!initial) throw missing();
        const r = await this.access.resource(tx, targetOf(initial));
        await this.access.lockAuthor(tx, r, initial.created_by);
        const row = await tx.invitation.findUnique({
          where: { id, ...scope(r) },
        });
        if (!row) throw missing();
        const rights = await this.access.require(tx, r, userId, "list");
        if (!rights.manage && row.created_by !== userId) throw missing();
        active(row);
        if (action === "revoke") {
          await tx.invitation.update({
            where: { id, ...pending },
            data: { revoked_at: new Date() },
          });
          return;
        }
        if (!(await this.validAuthor(tx, r, row))) throw new GoneException();
        const role = InviteRoleSchema.parse(row.role);
        if (await this.alreadyMember(tx, r, row.email, role))
          throw new ConflictException("Уже участник");
        if (Date.now() - row.last_sent_at.getTime() < 60000)
          throw new HttpException("Повторная отправка через минуту", 429);
        await this.limits.limit(userId, "mail", INVITE_HOURLY_MAX, 1, hour);
        await this.send(tx, r, row.email, role, row.created_by, row);
      },
      { timeout: 15000 },
    );
  }

  private async resolve(tx: Tx, userId: number, token: string) {
    if (token.startsWith("w.")) {
      const { resource, row } = await this.links.lookup(tx, token, "workspace");
      return {
        resource,
        role: InviteRoleSchema.parse(row.role),
        creator: row.creator,
        invitation: null,
      };
    }
    if (token.includes(".")) throw missing();
    const token_hash = hashAuthToken(token);
    const initial = await tx.invitation.findUnique({ where: { token_hash } });
    if (!initial) throw missing();
    const resource = await this.access.resource(tx, targetOf(initial));
    await this.access.lockAuthor(tx, resource, initial.created_by);
    const row = await tx.invitation.findUnique({
      where: { token_hash, ...scope(resource) },
      include: withAuthor,
    });
    if (!row) throw missing();
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { email: true, email_verified_at: true },
    });
    if (
      !user?.email_verified_at ||
      user.email.toLowerCase() !== row.email ||
      userId === row.created_by
    )
      throw new ForbiddenException("Нужна подтверждённая почта получателя");
    active(row);
    if (!(await this.validAuthor(tx, resource, row))) throw new GoneException();
    return {
      resource,
      role: InviteRoleSchema.parse(row.role),
      creator: row.creator,
      invitation: row,
    };
  }
  async preview(userId: number, token: string): Promise<InvitePreview> {
    await this.limits.limit(userId, "token", INVITE_MINUTE_MAX);
    return this.db.$transaction(async (tx) => {
      const {
        resource: { target, targetId, name },
        role,
        creator,
        invitation,
      } = await this.resolve(tx, userId, token);
      return {
        target,
        targetId,
        name,
        role,
        invitedBy: toUserSummary(creator),
        expiresAt: invitation?.expires_at.toISOString() ?? null,
      };
    });
  }
  async accept(userId: number, token: string): Promise<InviteAccepted> {
    await this.limits.limit(userId, "token", INVITE_MINUTE_MAX);
    const result = await this.db.$transaction(async (tx) => {
      const { resource, role, invitation } = await this.resolve(
        tx,
        userId,
        token,
      );
      const { target, targetId } = resource;
      if (await this.access.member(tx, resource, userId, role))
        throw new ConflictException("Уже участник");
      if (invitation) {
        const now = new Date();
        const { count } = await tx.invitation.updateMany({
          where: {
            id: invitation.id,
            token_hash: invitation.token_hash,
            ...pending,
            expires_at: { gt: now },
          },
          data: { accepted_at: now },
        });
        if (!count) throw new GoneException();
      }
      if (target === "board")
        await tx.boardMember.create({
          data: { board_id: targetId, user_id: userId, role },
        });
      else
        await tx.workspaceMember.create({
          data: { workspace_id: targetId, user_id: userId, role },
        });
      return { target, targetId, role };
    });
    await this.notifier.refresh(result.target, result.targetId, userId);
    return result;
  }
}
