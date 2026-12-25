import { WorkspaceBoards } from "./workspace-boards";

export async function WorkspacePage({ params }: PageProps<"/w/[workspaceId]">) {
  const { workspaceId } = await params;

  return <WorkspaceBoards key={workspaceId} workspaceId={workspaceId} />;
}
