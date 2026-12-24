import { Inject, Injectable } from "@nestjs/common";
import type { Profile, UpdateProfile } from "@tabula/contracts/http/profile";

import type { Prisma } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import type { SessionUser } from "../auth/session-request.js";
import { avatarUrl } from "./avatar.service.js";

const settingsSelect = {
  avatar_key: true,
  tg_status: true,
  tg_notifications: true,
} as const satisfies Prisma.UserProfileSelect;

const profileSelect = {
  id: true,
  email: true,
  username: true,
  profile: { select: settingsSelect },
} as const satisfies Prisma.UserSelect;

function toProfile(
  user: Prisma.UserGetPayload<{ select: typeof profileSelect }>,
): Profile {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    avatarKey: user.profile?.avatar_key ?? null,
    avatarUrl: user.profile?.avatar_key
      ? avatarUrl(user.id, user.profile.avatar_key)
      : null,
    tgStatus: user.profile?.tg_status ?? false,
    tgNotifications: user.profile?.tg_notifications ?? false,
  };
}

@Injectable()
export class UsersService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async getProfile(user: SessionUser) {
    const profile = await this.prisma.userProfile.findUnique({
      where: { user_id: user.id },
      select: settingsSelect,
    });
    return toProfile({ ...user, profile });
  }

  async updateProfile(
    id: number,
    { username, tgNotifications }: UpdateProfile,
  ) {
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
