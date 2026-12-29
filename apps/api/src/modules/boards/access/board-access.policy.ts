import { Inject, Injectable } from "@nestjs/common";
import type { BoardRole } from "@tabula/contracts/common";

import type { Prisma } from "../../../generated/prisma/client.js";
import { PrismaService } from "../../../prisma/prisma.service.js";

export type BoardAccessSubject = {
  id: string;
  workspace_id: string;
  created_by: number;
};

export abstract class BoardAccessPolicy {
  abstract shareAccess(
    tx: Prisma.TransactionClient,
    userId: number,
    viewerId: number,
  ): Promise<boolean>;

  abstract getRole(
    userId: number,
    board: BoardAccessSubject,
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
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {
    super();
  }

  async shareAccess(
    tx: Prisma.TransactionClient,
    userId: number,
    viewerId: number,
  ) {
    const participants = [userId, viewerId].map((id) => ({
      members: { some: { user_id: id } },
    }));
    const workspace = await tx.workspace.findFirst({
      where: { AND: participants },
      select: { id: true },
    });
    if (workspace) return true;
    // Одна и та же доска может быть доступна одному через пространство, другому напрямую.
    const board = await tx.board.findFirst({
      where: {
        deleted_at: null,
        AND: participants.map((member) => ({
          OR: [member, { workspace: member }],
        })),
      },
      select: { id: true },
    });
    return Boolean(board);
  }

  async getRole(userId: number, board: BoardAccessSubject) {
    const [workspaceRole, boardRole] = await Promise.all([
      this.memberRole(userId, board.workspace_id),
      this.boardMemberRole(userId, board.id),
    ]);
    const role = strongerRole(workspaceRole, boardRole);
    if (!role) {
      return null;
    }
    return board.created_by === userId ? "owner" : role;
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

  private async boardMemberRole(userId: number, boardId: string) {
    const member = await this.prisma.boardMember.findUnique({
      where: { board_id_user_id: { board_id: boardId, user_id: userId } },
      select: { role: true },
    });
    return member?.role ?? null;
  }

  private async memberRole(userId: number, workspaceId: string) {
    const member = await this.prisma.workspaceMember.findUnique({
      where: {
        workspace_id_user_id: { workspace_id: workspaceId, user_id: userId },
      },
      select: { role: true },
    });
    return member?.role ?? null;
  }
}

const roleStrength = {
  viewer: 1,
  editor: 2,
  owner: 3,
} as const satisfies Record<BoardRole, number>;

function strongerRole(left: BoardRole | null, right: BoardRole | null) {
  if (!left || !right) return left ?? right;
  return roleStrength[left] >= roleStrength[right] ? left : right;
}
