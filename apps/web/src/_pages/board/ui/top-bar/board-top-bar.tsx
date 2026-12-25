"use client";

import { useQuery } from "@tanstack/react-query";
import type { CollaborationStatus } from "apeiro/react";

import {
  authSessionQueryOptions,
  boardQueryOptions,
  workspacesQueryOptions,
} from "@/shared/api";
import { routes } from "@/shared/routes";

import { useRenameBoard } from "../../api/rename-board";
import { useBoardSession } from "../../model/board-session";
import { useBoardUi } from "../../model/board-ui";
import { ConnectionLabel } from "../connection/connection";
import { PresenceAvatars } from "../presence/presence-avatars";
import { Share } from "../share/share";
import { TopBar } from "./top-bar";

export function BoardTopBar({
  title,
  status,
}: {
  title: string;
  status: CollaborationStatus;
}) {
  const { boardId, role, readOnly } = useBoardSession();
  const toggleHistory = useBoardUi((state) => state.toggleHistory);
  const toggleResolvedComments = useBoardUi(
    (state) => state.toggleResolvedComments,
  );
  const setExportOpen = useBoardUi((state) => state.setExportOpen);
  const rename = useRenameBoard(boardId);
  const workspaceId = useQuery({
    ...boardQueryOptions(boardId),
    select: (board) => board.workspaceId,
  }).data;
  const email = useQuery({ ...authSessionQueryOptions(), enabled: false }).data
    ?.email;
  const member = useQuery({
    ...workspacesQueryOptions(email ?? ""),
    enabled: email !== undefined && workspaceId !== undefined,
    select: (workspaces) => workspaces.some(({ id }) => id === workspaceId),
  }).data;

  return (
    <TopBar
      title={title}
      backHref={
        workspaceId && member
          ? routes.workspace(workspaceId)
          : routes.workspaces
      }
      onRename={
        role === "owner" && !rename.isPending
          ? (next) => rename.mutate(next)
          : undefined
      }
      onHistoryToggle={toggleHistory}
      onResolvedCommentsToggle={toggleResolvedComments}
      onExport={() => setExportOpen(true)}
      share={readOnly ? undefined : <Share />}
      presence={<PresenceAvatars />}
      status={<ConnectionLabel status={status} />}
    />
  );
}
