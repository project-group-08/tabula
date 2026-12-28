import { z } from "zod";

import { UserIdSchema } from "../common/ids.js";
import { AVATAR_MAX_SIZE, AVATAR_MIME_TYPES } from "../common/limits.js";
import { AuthSessionSchema, UpdateAuthProfileSchema } from "./auth.js";

export const UploadAvatarMetaSchema = z.object({
  mime: z.enum(AVATAR_MIME_TYPES),
  size: z.int().positive().max(AVATAR_MAX_SIZE),
});

export const AvatarSchema = z.object({
  avatarUrl: z.string().min(1),
});

export type Avatar = z.infer<typeof AvatarSchema>;

export const ProfileSchema = AuthSessionSchema.pick({
  email: true,
  username: true,
}).extend({
  id: UserIdSchema,
  avatarKey: z.string().nullable(),
  avatarUrl: AvatarSchema.shape.avatarUrl.nullable().optional(),
  tgStatus: z.boolean(),
  tgNotifications: z.boolean(),
});

export type Profile = z.infer<typeof ProfileSchema>;

export const UpdateProfileSchema = z
  .strictObject({
    username: UpdateAuthProfileSchema.shape.username.optional(),
    tgNotifications: z.boolean().optional(),
  })
  .refine(
    ({ username, tgNotifications }) =>
      username !== undefined || tgNotifications !== undefined,
    "Укажите хотя бы одно поле профиля",
  );

export type UpdateProfile = z.infer<typeof UpdateProfileSchema>;
