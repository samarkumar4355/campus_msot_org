"use client";

import { usePathname } from "next/navigation";

import type { ReactNode } from "react";

import { PublicShell } from "@/components/shells/shells";
import { SubmitButton } from "@/components/ui/form";
import { logoutAction } from "@/lib/auth-actions";

export function PublicShellLayout({
  viewerEmail,
  mfaPending = false,
  children,
}: {
  viewerEmail: string | null;
  mfaPending?: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const account = viewerEmail ? (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-text-muted">{viewerEmail}</span>
      <form action={logoutAction}>
        <SubmitButton variant="secondary" size="sm">
          Sign out
        </SubmitButton>
      </form>
    </div>
  ) : undefined;

  return (
    <PublicShell pathname={pathname} nav={mfaPending ? [] : undefined} account={account}>
      {children}
    </PublicShell>
  );
}
