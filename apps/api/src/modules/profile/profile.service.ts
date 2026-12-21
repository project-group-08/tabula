import { Inject, Injectable } from "@nestjs/common";
import type { Profile, UpdateProfile } from "@tabula/contracts/http/profile";

import type { Prisma } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";

const profileSelect = {
  id: true,
  email: true,
  username: true,
  profile: {
    select: { avatar_key: true, tg_status: true, tg_notifications: true },
  },
} as const satisfies Prisma.UserSelect;

function toProfile(
  user: Prisma.UserGetPayload<{ select: typeof profileSelect }>,
): Profile {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    avatarKey: user.profile?.avatar_key ?? null,
    tgStatus: user.profile?.tg_status ?? false,
    tgNotifications: user.profile?.tg_notifications ?? false,
  };
}

@Injectable()
export class ProfileService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async get(id: number) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id },
      select: profileSelect,
    });
    return toProfile(user);
  }

  async update(id: number, { username, tgNotifications }: UpdateProfile) {
    const settings = { tg_notifications: tgNotifications };
    const user = await this.prisma.user.update({
      where: { id },
      data: {
        updated_at: new Date(),
        ...(username !== undefined && { username }),
        ...(tgNotifications !== undefined && {
          profile: { upsert: { create: settings, update: settings } },
        }),
      },
      select: profileSelect,
    });
    return toProfile(user);
  }
}
