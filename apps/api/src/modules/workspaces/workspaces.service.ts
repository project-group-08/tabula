import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";

import type { Prisma } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { BoardAccessNotifier } from "../boards/access/board-access.notifier.js";

@Injectable()
export class WorkspacesService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(BoardAccessNotifier) private readonly notifier: BoardAccessNotifier,
  ) {}

  async createWorkspace(name: string, userId: number) {
    return this.prisma.workspace.create({
      data: {
        name,
        created_by: userId,
        members: { create: { user_id: userId, role: "owner" } },
      },
    });
  }

  async editWorkspace(id: string, name: string, userId: number) {
    const [workspace] = await this.prisma.workspace.updateManyAndReturn({
      where: ownedSharedWorkspace(id, userId),
      data: { name, updated_at: new Date() },
    });

    if (!workspace) {
      return this.explainDenial(id, userId, {
        personal: "Личное пространство нельзя переименовать",
        notOwner: "Нет прав на изменение workspace",
      });
    }

    return workspace;
  }

  async getAllWorkspaces(userId: number) {
    const workspaces = await this.prisma.workspace.findMany({
      where: { members: { some: { user_id: userId } } },
      orderBy: { created_at: "asc" },
      select: {
        id: true,
        name: true,
        personal_user_id: true,
        _count: { select: { members: true } },
      },
    });

    return {
      workspaces: workspaces
        .map(({ _count, personal_user_id, ...workspace }) => ({
          ...workspace,
          memberCount: _count.members,
          personal: personal_user_id === userId,
        }))
        .sort((a, b) => Number(b.personal) - Number(a.personal)),
    };
  }

  async removeWorkspace(workspaceId: string, userId: number) {
    const boardIds = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM workspaces WHERE id = ${workspaceId}::uuid FOR UPDATE`;
      const boards = await tx.board.findMany({
        where: { workspace_id: workspaceId },
        select: { id: true },
      });
      const { count } = await tx.workspace.deleteMany({
        where: ownedSharedWorkspace(workspaceId, userId),
      });
      return count === 0 ? null : boards.map(({ id }) => id);
    });

    if (!boardIds) {
      return this.explainDenial(workspaceId, userId, {
        personal: "Личное пространство нельзя удалить",
        notOwner: "Нет прав на удаление workspace",
      });
    }
    await Promise.all(boardIds.map((id) => this.notifier.boardDeleted(id)));
  }

  async getWorkspaceMembers(workspaceId: string, userId: number) {
    const workspace = await this.prisma.workspace.findFirst({
      where: { id: workspaceId, members: { some: { user_id: userId } } },
      select: {
        members: {
          select: {
            user_id: true,
            role: true,
            user: { select: { username: true, email: true } },
          },
        },
      },
    });

    if (!workspace) {
      throw new NotFoundException("Workspace не найден");
    }

    return {
      members: workspace.members.map(({ user_id, role, user }) => ({
        userId: user_id,
        username: user.username,
        email: user.email,
        role,
      })),
    };
  }

  private async explainDenial(
    workspaceId: string,
    userId: number,
    messages: { personal: string; notOwner: string },
  ): Promise<never> {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId, members: { some: { user_id: userId } } },
      select: { id: true, personal_user_id: true },
    });

    if (!workspace) {
      throw new NotFoundException("Workspace не найден");
    }
    if (workspace.personal_user_id !== null) {
      throw new ForbiddenException(messages.personal);
    }
    throw new ForbiddenException(messages.notOwner);
  }
}

function ownedSharedWorkspace(
  workspaceId: string,
  userId: number,
): Prisma.WorkspaceWhereInput {
  return {
    id: workspaceId,
    personal_user_id: null,
    members: { some: { user_id: userId, role: "owner" } },
  };
}
