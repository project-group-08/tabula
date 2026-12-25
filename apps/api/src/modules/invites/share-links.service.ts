import { Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import {
  InviteRoleSchema,
  REGENERATE_MINUTE_MAX,
  ShareTokenSchema,
  type InviteRole,
  type OpenBoard,
} from "@tabula/contracts/http/invites";

import { PrismaService } from "../../prisma/prisma.service.js";
import { SessionLinks } from "../auth/session-links.js";
import { BoardAccessNotifier } from "../boards/access/board-access.notifier.js";
import {
  BoardAccessPolicy,
  strongerRole,
} from "../boards/access/board-access.policy.js";
import {
  InviteAccess,
  missing,
  scope,
  targetOf,
  type Target,
  type Tx,
} from "./invite-access.js";
import { ShareSecret } from "./share-secret.js";

@Injectable()
export class ShareLinksService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(InviteAccess) private readonly access: InviteAccess,
    @Inject(ShareSecret) private readonly secret: ShareSecret,
    @Inject(SessionLinks) private readonly sessions: SessionLinks,
    @Inject(BoardAccessPolicy) private readonly policy: BoardAccessPolicy,
    @Inject(BoardAccessNotifier) private readonly notifier: BoardAccessNotifier,
  ) {}

  async manage(
    userId: number,
    target: Target,
    action: "get" | "delete" | "regenerate" | InviteRole,
  ) {
    if (action === "regenerate")
      await this.sessions.limit(userId, "regenerate", REGENERATE_MINUTE_MAX);
    const result = await this.db.$transaction(async (tx) => {
      const r = await this.access.resource(tx, target);
      await this.access.lockAuthor(tx, r, userId);
      await this.access.require(
        tx,
        r,
        userId,
        action === "get" ? "invite" : "manage",
      );
      const row = await tx.shareLink.findFirst({ where: scope(r) });
      if (action === "get") {
        if (!row) throw missing();
        return this.secret.response(row);
      }
      if (action === "delete") {
        // Прошлый DELETE мог зафиксироваться до сбоя уведомления сокетов.
        if (!row) return null;
        await tx.shareLink.delete({ where: { id: row.id } });
        return;
      }
      if (action === "regenerate") {
        if (!row) throw missing();
        await tx.shareLink.delete({ where: { id: row.id } });
      }
      const role =
        action === "regenerate" ? InviteRoleSchema.parse(row?.role) : action;
      const updated =
        row && action !== "regenerate"
          ? await tx.shareLink.update({ where: { id: row.id }, data: { role } })
          : await tx.shareLink.create({
              data: {
                ...scope(r),
                ...this.secret.issue(r),
                created_by: userId,
                role,
              },
            });
      return this.secret.response(updated);
    });
    if (action !== "get" && target.target === "board")
      await this.notifier.refresh("board", target.targetId);
    if (result === null) throw missing();
    return result;
  }

  async lookup(tx: Tx, token: string, kind: Target["target"]) {
    if (!ShareTokenSchema.safeParse(token).success) throw missing();
    const id = token.split(".")[1]!;
    const initial = await tx.shareLink.findUnique({ where: { id } });
    if (!initial || targetOf(initial).target !== kind) throw missing();
    this.secret.verify(initial, token);
    const resource = await this.access.resource(tx, targetOf(initial));
    const row = await tx.shareLink.findUnique({
      where: { id, ...scope(resource) },
      include: { creator: { select: { id: true, username: true } } },
    });
    if (!row) throw missing();
    this.secret.verify(row, token);
    return { resource, row };
  }

  async open(
    userId: number,
    sessionId: bigint,
    token: string,
  ): Promise<OpenBoard> {
    const result = await this.db.$transaction(async (tx) => {
      const { resource, row } = await this.lookup(tx, token, "board");
      if (!resource.board) throw missing();
      const permanent = await this.policy.getRole(userId, resource.board, tx);
      const role = InviteRoleSchema.parse(row.role);
      // Refresh и logout меняют эту же строку. Привязка должна появиться
      // до продления или удаления ключей сессии, если open начался первым.
      const [session] = await tx.$queryRaw<{ refresh_expires_at: Date }[]>`
        SELECT refresh_expires_at FROM sessions
        WHERE id=${sessionId} AND user_id=${userId} AND revoked_at IS NULL
          AND refresh_expires_at > (clock_timestamp() AT TIME ZONE 'UTC') FOR SHARE`;
      if (!session) throw new UnauthorizedException();
      await this.sessions.save(
        sessionId,
        resource.board.id,
        row.id,
        session.refresh_expires_at,
      );
      return {
        boardId: resource.board.id,
        role: strongerRole(permanent, role) ?? role,
      };
    });
    await this.notifier.refresh("board", result.boardId, userId);
    return result;
  }
}
