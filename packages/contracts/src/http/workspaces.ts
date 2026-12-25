import { z } from "zod";

import {
  WORKSPACE_LOGO_MAX_SIZE,
  WORKSPACE_LOGO_MIME_TYPES,
} from "../common/limits.js";

export const CreateWorkspaceSchema = z.object({
  name: z.string().trim().min(1).max(255),
});

export type CreateWorkspace = z.infer<typeof CreateWorkspaceSchema>;

export const EditWorkspaceSchema = z.object({
  name: z.string().trim().min(1).max(255),
});

export type EditWorkspace = z.infer<typeof EditWorkspaceSchema>;

export const WorkspaceMutationResponseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  personal_user_id: z.int().nullable(),
  logo_asset_id: z.uuid().nullable(),
  created_by: z.int(),
  created_at: z.iso.datetime(),
  updated_at: z.iso.datetime(),
});

export const WorkspaceMemberSchema = z.object({
  userId: z.number().int(),
  username: z.string().nullable(),
  email: z.email(),
  role: z.enum(["owner", "editor", "viewer"]),
});

export const WorkspaceMembersResponseSchema = z.object({
  members: z.array(WorkspaceMemberSchema),
});

export type WorkspaceMembersResponse = z.infer<
  typeof WorkspaceMembersResponseSchema
>;

export const WorkspaceSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  memberCount: z.number().int().nonnegative(),
  personal: z.boolean().default(false),
  logoUrl: z.string().nullable().optional(),
});

export type WorkspaceSummary = z.infer<typeof WorkspaceSummarySchema>;

export const WorkspaceLogoMimeSchema = z.enum(WORKSPACE_LOGO_MIME_TYPES);

export type WorkspaceLogoMime = z.infer<typeof WorkspaceLogoMimeSchema>;

export const UploadWorkspaceLogoMetaSchema = z.object({
  mime: WorkspaceLogoMimeSchema,
  size: z.int().positive().max(WORKSPACE_LOGO_MAX_SIZE),
});

export type UploadWorkspaceLogoMeta = z.infer<
  typeof UploadWorkspaceLogoMetaSchema
>;

export const WorkspaceLogoSchema = z.object({
  logoUrl: z.string(),
});

export type WorkspaceLogo = z.infer<typeof WorkspaceLogoSchema>;

export const GetWorkspacesResponseSchema = z.object({
  workspaces: z.array(WorkspaceSummarySchema),
});

export type GetWorkspacesResponse = z.infer<typeof GetWorkspacesResponseSchema>;
