import { WorkspaceSettings } from "./workspace-settings";

export async function WorkspaceSettingsPage({
  params,
}: PageProps<"/w/[workspaceId]/settings">) {
  const { workspaceId } = await params;

  return <WorkspaceSettings key={workspaceId} workspaceId={workspaceId} />;
}
