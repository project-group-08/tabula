import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type {
  InviteAccepted,
  InviteRole,
} from "@tabula/contracts/http/invites";

import type { Invitation, Prisma } from "../../generated/prisma/client.js";
import {
  BoardAccessPolicy,
  permanentBoardRole,
  strongerRole,
  type BoardAccessSubject,
} from "../boards/access/board-access.policy.js";

export type Tx = Prisma.TransactionClient;
export type Target = Pick<InviteAccepted, "target" | "targetId">;
export type Resource = Target & { name: string; board?: BoardAccessSubject };
export const missing = () =>
  new NotFoundException("Приглашение или ресурс недоступны");
export function targetOf(
  row: Pick<Invitation, "workspace_id" | "board_id">,
): Target {
  if (row.board_id) return { target: "board", targetId: row.board_id };
  if (row.workspace_id)
    return { target: "workspace", targetId: row.workspace_id };
  throw missing();
}
export function scope({ target, targetId }: Target) {
  return target === "board"
    ? { board_id: targetId }
    : { workspace_id: targetId };
}

@Injectable()
export class InviteAccess {
  constructor(
    @Inject(BoardAccessPolicy) private readonly policy: BoardAccessPolicy,
  ) {}

  // Единый порядок блокировок для писем и общих ссылок. Вступление в пространство
  // может изменить наследуемую роль одновременно с принятием письма на доску.
  async resource(tx: Tx, { target, targetId }: Target): Promise<Resource> {
    if (target === "workspace") {
      const [row] = await tx.$queryRaw<{ id: string; name: string }[]>`
       SELECT id,name FROM workspaces WHERE id=${targetId}::uuid AND personal_user_id IS NULL FOR UPDATE`;
      if (!row) throw missing();
      return { target, targetId: row.id, name: row.name };
    }
    const [board] = await tx.$queryRaw<
      (BoardAccessSubject & { title: string })[]
    >`
     SELECT b.id,b.title,b.workspace_id,b.created_by FROM boards b
     JOIN workspaces w ON w.id=b.workspace_id
     WHERE b.id=${targetId}::uuid AND b.deleted_at IS NULL FOR SHARE OF w FOR UPDATE OF b`;
    if (!board) throw missing();
    return { target, targetId: board.id, name: board.title, board };
  }

  async permissions(tx: Tx, r: Resource, userId: number) {
    const role = r.board
      ? await this.policy.getRole(userId, r.board, tx)
      : (
          await tx.workspaceMember.findUnique({
            where: {
              workspace_id_user_id: {
                workspace_id: r.targetId,
                user_id: userId,
              },
            },
          })
        )?.role;
    if (!role) return null;
    const codes = await tx.rolePermission.findMany({
      where: {
        role_code: role,
        permission_code: {
          in: [`${r.target}.invite`, `${r.target}.members.manage`],
        },
      },
      select: { permission_code: true },
    });
    return {
      invite: codes.some((p) => p.permission_code === `${r.target}.invite`),
      manage: codes.some(
        (p) => p.permission_code === `${r.target}.members.manage`,
      ),
    };
  }

  // Держим роль автора до записи приглашения: параллельный отзыв прав увидит
  // новое письмо в триггере, даже если проверка прав началась раньше отзыва.
  async lockAuthor(tx: Tx, r: Resource, userId: number) {
    await tx.$queryRaw`SELECT user_id FROM workspace_members
    WHERE workspace_id=${r.board?.workspace_id ?? r.targetId}::uuid AND user_id=${userId} FOR SHARE`;
    if (r.board)
      await tx.$queryRaw`SELECT user_id FROM board_members
    WHERE board_id=${r.targetId}::uuid AND user_id=${userId} FOR SHARE`;
  }

  async require(
    tx: Tx,
    r: Resource,
    userId: number,
    action: "invite" | "manage" | "list",
  ) {
    const rights = await this.permissions(tx, r, userId);
    if (!rights) throw missing();
    if (action === "list" ? !rights.invite && !rights.manage : !rights[action])
      throw new ForbiddenException("Недостаточно прав");
    return rights;
  }
  async member(tx: Tx, r: Resource, userId: number, role: InviteRole) {
    if (!r.board)
      return !!(await tx.workspaceMember.findUnique({
        where: {
          workspace_id_user_id: { workspace_id: r.targetId, user_id: userId },
        },
      }));
    const direct = await tx.boardMember.findUnique({
      where: { board_id_user_id: { board_id: r.targetId, user_id: userId } },
    });
    if (direct) return true;
    const current = await this.policy.getRole(userId, r.board, tx);
    return current !== null && strongerRole(current, role) === current;
  }

  // Для списка одним набором запросов проверяем авторов и получателей:
  // транзакция не должна держать блокировку на время запроса к каждому адресу.
  async visible(tx: Tx, r: Resource, rows: Invitation[]) {
    const workspace_id = r.board?.workspace_id ?? r.targetId;
    const users = await tx.user.findMany({
      where: {
        OR: [
          { email: { in: rows.map((row) => row.email) } },
          { id: { in: rows.map((row) => row.created_by) } },
        ],
      },
      select: {
        id: true,
        email: true,
        workspace_memberships: {
          where: { workspace_id },
          select: { role: true },
        },
        board_memberships: r.board
          ? { where: { board_id: r.targetId }, select: { role: true } }
          : false,
      },
    });
    const allowed = await tx.rolePermission.findMany({
      where: { permission_code: `${r.target}.invite` },
      select: { role_code: true },
    });
    const byId = new Map(users.map((user) => [user.id, user]));
    const byEmail = new Map(users.map((user) => [user.email, user]));
    const roleOf = (user: (typeof users)[number]) => {
      const inherited = user.workspace_memberships[0]?.role ?? null;
      return r.board
        ? permanentBoardRole(
            r.board,
            user.id,
            inherited,
            user.board_memberships[0]?.role ?? null,
          )
        : inherited;
    };
    return (row: Invitation) => {
      const author = byId.get(row.created_by);
      if (!author || !allowed.some((p) => p.role_code === roleOf(author)))
        return false;
      const recipient = byEmail.get(row.email);
      if (!recipient) return true;
      if (!r.board || recipient.board_memberships.length)
        return !roleOf(recipient);
      const current = roleOf(recipient);
      return !current || strongerRole(current, row.role) !== current;
    };
  }
}
