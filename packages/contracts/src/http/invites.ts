import { z } from "zod";

import {
  BoardIdSchema,
  BoardRoleSchema,
  UserSummarySchema,
  WorkspaceIdSchema,
} from "../common/index.js";
import { RequestEmailLinkSchema, VerifyEmailLinkSchema } from "./auth.js";

export const INVITE_BATCH_MAX = 20;
export const INVITE_HOURLY_MAX = 60;
export const INVITE_MINUTE_MAX = 30;
export const REGENERATE_MINUTE_MAX = 5;
export const InviteIdSchema = z.uuid();
export const InviteErrorSchema = z.object({
  statusCode: z.int(),
  message: z.union([z.string(), z.array(z.string())]),
  error: z.string().optional(),
});
export type InviteError = z.infer<typeof InviteErrorSchema>;
export const InviteParamsSchema = z.union([
  z.object({ workspaceId: WorkspaceIdSchema }),
  z.object({ boardId: BoardIdSchema }),
]);
export type InviteParams = z.infer<typeof InviteParamsSchema>;
export const InviteRoleSchema = BoardRoleSchema.exclude(["owner"]);
export type InviteRole = z.infer<typeof InviteRoleSchema>;
export const ShareLinkInputSchema = z.object({ role: InviteRoleSchema });
export type ShareLinkInput = z.infer<typeof ShareLinkInputSchema>;
export const ShareLinkSchema = ShareLinkInputSchema.extend({ url: z.url() });
export type ShareLink = z.infer<typeof ShareLinkSchema>;
const email = RequestEmailLinkSchema.shape.email;
export const CreateInvitesSchema = ShareLinkInputSchema.extend({
  emails: z.array(email).min(1).max(INVITE_BATCH_MAX),
});
export type CreateInvites = z.infer<typeof CreateInvitesSchema>;
export const InviteResultSchema = z.discriminatedUnion("status", [
  z.object({ email, status: z.literal("invited"), inviteId: InviteIdSchema }),
  z.object({
    email,
    status: z.enum(["self", "already_member", "duplicate", "queue_failed"]),
  }),
]);
export type InviteResult = z.infer<typeof InviteResultSchema>;
export const InviteResultsSchema = z.object({
  results: z.array(InviteResultSchema),
});
export type InviteResults = z.infer<typeof InviteResultsSchema>;
export const InviteListSchema = z.object({
  items: z.array(
    ShareLinkInputSchema.extend({
      id: InviteIdSchema,
      email,
      invitedBy: UserSummarySchema,
      createdAt: z.iso.datetime(),
      expiresAt: z.iso.datetime(),
    }),
  ),
});
export type InviteList = z.infer<typeof InviteListSchema>;
export const ShareTokenSchema = z.templateLiteral([
  z.enum(["b", "w"]),
  ".",
  z.uuid(),
  ".",
  z.string().regex(/^[A-Za-z0-9_-]{43}$/),
]);
export const InviteTokenSchema = z.object({
  token: z.union([VerifyEmailLinkSchema.shape.token, ShareTokenSchema]),
});
export type InviteToken = z.infer<typeof InviteTokenSchema>;
export const InviteAcceptedSchema = ShareLinkInputSchema.extend({
  target: z.enum(["board", "workspace"]),
  targetId: z.union([BoardIdSchema, WorkspaceIdSchema]),
});
export type InviteAccepted = z.infer<typeof InviteAcceptedSchema>;
export const InvitePreviewSchema = InviteAcceptedSchema.extend({
  name: z.string(),
  invitedBy: UserSummarySchema,
  expiresAt: z.iso.datetime().nullable(),
});
export type InvitePreview = z.infer<typeof InvitePreviewSchema>;
export const OpenBoardSchema = z.object({
  boardId: BoardIdSchema,
  role: BoardRoleSchema,
});
export type OpenBoard = z.infer<typeof OpenBoardSchema>;
