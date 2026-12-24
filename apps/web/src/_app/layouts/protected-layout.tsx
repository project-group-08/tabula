"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { AuthGuard } from "@/features/auth";

export function ProtectedLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  return <AuthGuard pathname={pathname}>{children}</AuthGuard>;
}
