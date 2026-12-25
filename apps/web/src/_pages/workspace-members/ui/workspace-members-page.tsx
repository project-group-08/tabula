import { MembersList } from "./members-list";

export async function WorkspaceMembersPage({
  params,
}: PageProps<"/w/[workspaceId]/members">) {
  const { workspaceId } = await params;

  return <MembersList key={workspaceId} workspaceId={workspaceId} />;
}
