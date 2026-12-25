"use client";

import { useParams, useSelectedLayoutSegments } from "next/navigation";
import type { ReactNode } from "react";

import { workspaceSections } from "@/shared/routes";
import { AppShell } from "@/widgets/app-shell";

export function WorkspaceLayout({ children }: { children: ReactNode }) {
  const { workspaceId } = useParams();
  const [, segment] = useSelectedLayoutSegments();
  const section =
    workspaceSections.find((item) => item === segment) ?? "boards";

  return (
    <AppShell
      workspaceId={typeof workspaceId === "string" ? workspaceId : undefined}
      section={section}
    >
      {children}
    </AppShell>
  );
}
