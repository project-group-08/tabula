"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { authSessionQueryOptions, workspacesQueryOptions } from "@/shared/api";
import { routes } from "@/shared/routes";

export function WorkspacesPage() {
  const router = useRouter();
  const session = useQuery({ ...authSessionQueryOptions(), enabled: false });
  const workspaces = useQuery({
    ...workspacesQueryOptions(session.data?.email ?? ""),
    enabled: session.data !== undefined,
  });
  const personal =
    workspaces.data?.find((workspace) => workspace.personal) ??
    workspaces.data?.[0];

  useEffect(() => {
    if (personal) router.replace(routes.workspace(personal.id));
  }, [personal, router]);

  return null;
}
