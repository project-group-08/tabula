import { z } from "zod";

import { UserIdSchema } from "../common/ids.js";
import { AuthSessionSchema, UpdateAuthProfileSchema } from "./auth.js";

export const ProfileSchema = AuthSessionSchema.pick({
  email: true,
  username: true,
}).extend({
  id: UserIdSchema,
  avatarKey: z.string().nullable(),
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
