import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from "@nestjs/common";
import { WorkspaceIdSchema } from "@tabula/contracts/common";
import {
  UploadWorkspaceLogoMetaSchema,
  WorkspaceLogoMimeSchema,
  type WorkspaceLogo,
} from "@tabula/contracts/http/workspaces";

import type { Prisma } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { BoardAccessNotifier } from "../boards/access/board-access.notifier.js";
import { AssetsService } from "../files/assets.service.js";
import { matchesSignature } from "../files/file-signature.js";
import { FileStorage } from "../files/file-storage.js";
import type { UploadedFile } from "../files/files.service.js";

const UPDATE_WORKSPACE_PERMISSION = "workspace.update";

@Injectable()
export class WorkspacesService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(FileStorage) private readonly storage: FileStorage,
    @Inject(AssetsService) private readonly assets: AssetsService,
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
        logo_asset_id: true,
        _count: { select: { members: true } },
      },
    });

    return {
      workspaces: workspaces
        .map(({ _count, personal_user_id, logo_asset_id, ...workspace }) => ({
          ...workspace,
          memberCount: _count.members,
          personal: personal_user_id === userId,
          logoUrl: logo_asset_id
            ? workspaceLogoUrl(workspace.id, logo_asset_id)
            : null,
        }))
        .sort((a, b) => Number(b.personal) - Number(a.personal)),
    };
  }

  async removeWorkspace(workspaceId: string, userId: number) {
    const where = ownedSharedWorkspace(workspaceId, userId);
    const removed = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM workspaces WHERE id = ${workspaceId}::uuid FOR UPDATE`;
      const removable = await tx.workspace.findFirst({
        where,
        select: { logo: { select: { id: true, path: true } } },
      });
      if (!removable) return null;
      const boards = await tx.board.findMany({
        where: { workspace_id: workspaceId },
        select: { id: true },
      });
      await tx.asset.updateMany({
        where: { board: { workspace: where }, status: "pending" },
        data: { board_id: null },
      });
      await tx.asset.updateMany({
        where: { board: { workspace: where } },
        data: { board_id: null, status: "deleting", deleted_at: new Date() },
      });
      if (removable.logo) {
        await tx.asset.update({
          where: { id: removable.logo.id },
          data: { status: "deleting", deleted_at: new Date() },
        });
      }
      const deleted = await tx.workspace.deleteMany({ where });
      return deleted.count === 0
        ? null
        : { logo: removable.logo, boardIds: boards.map(({ id }) => id) };
    });

    if (!removed) {
      return this.explainDenial(workspaceId, userId, {
        personal: "Личное пространство нельзя удалить",
        notOwner: "Нет прав на удаление workspace",
      });
    }
    await Promise.all(
      removed.boardIds.map((id) => this.notifier.boardDeleted(id)),
    );
    if (removed.logo) await this.assets.discard(removed.logo);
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

  async uploadLogo(
    workspaceId: string,
    userId: number,
    file: UploadedFile,
  ): Promise<WorkspaceLogo> {
    try {
      if (!WorkspaceIdSchema.safeParse(workspaceId).success) {
        throw new BadRequestException("Validation failed (uuid is expected)");
      }
      const workspace = await this.requireLogoEditor(workspaceId, userId);
      const meta = await checkLogo(file);
      const id = randomUUID();
      const path = `workspaces/${workspaceId}/logo/${id}`;
      await this.assets.store(
        {
          id,
          uploaded_by: userId,
          mime: meta.mime,
          size_bytes: meta.size,
          original_name: "logo",
          path,
        },
        file,
      );

      const previous = workspace.logo;
      const replaced = await this.prisma
        .$transaction(async (tx) => {
          const { count } = await tx.workspace.updateMany({
            where: { id: workspaceId, logo_asset_id: previous?.id ?? null },
            data: { logo_asset_id: id, updated_at: new Date() },
          });
          if (count === 0) return false;
          const ready = await tx.asset.updateMany({
            where: { id, status: "pending", deleted_at: null },
            data: { status: "ready" },
          });
          if (ready.count === 0) {
            throw new ConflictException(
              "Логотип только что изменили, попробуйте ещё раз",
            );
          }
          if (previous) {
            await tx.asset.update({
              where: { id: previous.id },
              data: { status: "deleting", deleted_at: new Date() },
            });
          }
          return true;
        })
        .catch(async (error: unknown) => {
          await this.assets.discard({ id, path });
          throw error;
        });

      if (!replaced) {
        await this.assets.discard({ id, path });
        throw new ConflictException(
          "Логотип только что изменили, попробуйте ещё раз",
        );
      }
      if (previous) await this.assets.discard(previous);
      return { logoUrl: workspaceLogoUrl(workspaceId, id) };
    } finally {
      await rm(file.path, { force: true });
    }
  }

  async removeLogo(workspaceId: string, userId: number) {
    const { logo } = await this.requireLogoEditor(workspaceId, userId);
    if (!logo) return;

    const removed = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.workspace.updateMany({
        where: { id: workspaceId, logo_asset_id: logo.id },
        data: { logo_asset_id: null, updated_at: new Date() },
      });
      if (count === 0) return false;
      await tx.asset.update({
        where: { id: logo.id },
        data: { status: "deleting", deleted_at: new Date() },
      });
      return true;
    });
    if (removed) await this.assets.discard(logo);
  }

  async readLogo(workspaceId: string, logoId: string, userId: number) {
    const workspace = await this.findWithLogo(workspaceId, userId);
    const logo = workspace?.logo;
    if (logo?.id !== logoId) {
      throw new NotFoundException("Логотип не найден");
    }
    const stream = await this.storage.read(logo.path);
    if (!stream) {
      throw new NotFoundException("Логотип не найден");
    }
    return { mime: logo.mime, size: Number(logo.size_bytes), stream };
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

  private findWithLogo(workspaceId: string, userId: number) {
    return this.prisma.workspace.findFirst({
      where: { id: workspaceId, members: { some: { user_id: userId } } },
      select: {
        personal_user_id: true,
        logo: {
          select: { id: true, path: true, mime: true, size_bytes: true },
        },
        members: {
          where: { user_id: userId },
          select: {
            assigned_role: {
              select: {
                permissions: {
                  where: { permission_code: UPDATE_WORKSPACE_PERMISSION },
                  select: { permission_code: true },
                },
              },
            },
          },
        },
      },
    });
  }

  private async requireLogoEditor(workspaceId: string, userId: number) {
    const workspace = await this.findWithLogo(workspaceId, userId);
    if (!workspace) {
      throw new NotFoundException("Workspace не найден");
    }
    if (workspace.personal_user_id !== null) {
      throw new ForbiddenException("У личного пространства нет логотипа");
    }
    const permissions = workspace.members[0]?.assigned_role.permissions ?? [];
    if (permissions.length === 0) {
      throw new ForbiddenException(
        "Логотип может менять только владелец пространства",
      );
    }
    return workspace;
  }
}

function workspaceLogoUrl(workspaceId: string, logoId: string) {
  return `/api/workspaces/${workspaceId}/logo/${logoId}`;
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

async function checkLogo(file: UploadedFile) {
  if (!WorkspaceLogoMimeSchema.safeParse(file.mimetype).success) {
    throw new UnsupportedMediaTypeException("Подойдёт только PNG или JPG");
  }
  const meta = UploadWorkspaceLogoMetaSchema.safeParse({
    mime: file.mimetype,
    size: file.size,
  });
  if (!meta.success) {
    throw new PayloadTooLargeException("Файл больше 2 МБ");
  }
  if (!(await matchesSignature(file.path, meta.data.mime))) {
    throw new UnsupportedMediaTypeException(
      "Содержимое файла не совпадает с его типом",
    );
  }
  return meta.data;
}
