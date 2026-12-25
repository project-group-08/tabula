import { Inject, Injectable } from "@nestjs/common";
import type { BoardRole } from "@tabula/contracts/common";

import type { Prisma } from "../../../generated/prisma/client.js";
import { PrismaService } from "../../../prisma/prisma.service.js";
import { SessionLinks } from "../../auth/session-links.js";

export type BoardAccessSubject = {
  id: string;
  workspace_id: string;
  created_by: number;
};

export abstract class BoardAccessPolicy {
  abstract resolve(
    userId: number,
    board: BoardAccessSubject,
    sessionId?: string,
    tx?: Prisma.TransactionClient,
  ): Promise<{ role: BoardRole | null; permanentRole: BoardRole | null }>;
  abstract getRole(
    userId: number,
    board: BoardAccessSubject,
    tx?: Prisma.TransactionClient,
  ): Promise<BoardRole | null>;

  abstract canCreate(
    userId: number,
    workspaceId: string,
  ): Promise<boolean | null>;

  abstract listScope(
    userId: number,
    workspaceId: string,
    list: "boards" | "trash",
  ): Promise<BoardListScope | null>;
}

export type BoardListScope = { createdBy: number | null };

const CREATE_BOARD_PERMISSION = "workspace.board.create";

@Injectable()
export class WorkspaceBoardAccessPolicy extends BoardAccessPolicy {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SessionLinks) private readonly links: SessionLinks,
  ) {
    super();
  }

  async resolve(
    userId: number,
    board: BoardAccessSubject,
    sessionId?: string,
    tx: Prisma.TransactionClient = this.prisma,
  ) {
    const permanentRole = await this.getRole(userId, board, tx);
    if (!sessionId || permanentRole === "owner" || permanentRole === "editor")
      return { role: permanentRole, permanentRole };
    const id = await this.links.get(sessionId, board.id);
    const link = id
      ? await tx.shareLink.findUnique({
          where: { id, board_id: board.id },
          select: { role: true },
        })
      : null;
    return {
      role: strongerRole(
        permanentRole,
        link && link.role !== "owner" ? link.role : null,
      ),
      permanentRole,
    };
  }

  async getRole(
    userId: number,
    board: BoardAccessSubject,
    tx: Prisma.TransactionClient = this.prisma,
  ) {
    const [workspaceRole, boardRole] = await Promise.all([
      this.memberRole(userId, board.workspace_id, tx),
      this.boardMemberRole(userId, board.id, tx),
    ]);
    return permanentBoardRole(board, userId, workspaceRole, boardRole);
  }

  async canCreate(userId: number, workspaceId: string) {
    const member = await this.prisma.workspaceMember.findUnique({
      where: {
        workspace_id_user_id: { workspace_id: workspaceId, user_id: userId },
      },
      select: {
        assigned_role: {
          select: {
            permissions: {
              where: { permission_code: CREATE_BOARD_PERMISSION },
              select: { permission_code: true },
            },
          },
        },
      },
    });
    return member ? member.assigned_role.permissions.length > 0 : null;
  }

  async listScope(userId: number, workspaceId: string) {
    const role = await this.memberRole(userId, workspaceId);
    return role ? { createdBy: null } : null;
  }

  private async boardMemberRole(
    userId: number,
    boardId: string,
    tx: Prisma.TransactionClient,
  ) {
    const member = await tx.boardMember.findUnique({
      where: { board_id_user_id: { board_id: boardId, user_id: userId } },
      select: { role: true },
    });
    return member?.role ?? null;
  }

  private async memberRole(
    userId: number,
    workspaceId: string,
    tx: Prisma.TransactionClient = this.prisma,
  ) {
    const member = await tx.workspaceMember.findUnique({
      where: {
        workspace_id_user_id: { workspace_id: workspaceId, user_id: userId },
      },
      select: { role: true },
    });
    return member?.role ?? null;
  }
}

export function permanentBoardRole(
  board: BoardAccessSubject,
  userId: number,
  workspaceRole: BoardRole | null,
  boardRole: BoardRole | null,
) {
  const role = strongerRole(workspaceRole, boardRole);
  return role && board.created_by === userId ? "owner" : role;
}

const roleStrength = {
  viewer: 1,
  editor: 2,
  owner: 3,
} as const satisfies Record<BoardRole, number>;

export function strongerRole(left: BoardRole | null, right: BoardRole | null) {
  if (!left || !right) return left ?? right;
  return roleStrength[left] >= roleStrength[right] ? left : right;
}
