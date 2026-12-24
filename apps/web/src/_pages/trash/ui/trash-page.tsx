import { TrashList } from "./trash-list";

export async function TrashPage({
  params,
}: PageProps<"/w/[workspaceId]/trash">) {
  const { workspaceId } = await params;

  return <TrashList key={workspaceId} workspaceId={workspaceId} />;
}
