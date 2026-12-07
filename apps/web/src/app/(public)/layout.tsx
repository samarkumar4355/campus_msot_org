import type { ReactNode } from "react";

import { PublicShellLayout } from "@/components/shells/public-shell-layout";
import { getCurrentSessionWithMfa } from "@/lib/auth";

export default async function PublicLayout({ children }: Readonly<{ children: ReactNode }>) {
  const ctx = await getCurrentSessionWithMfa();
  return (
    <PublicShellLayout
      viewerEmail={ctx?.session.user.email ?? null}
      mfaPending={Boolean(ctx && !ctx.mfaSatisfied)}
    >
      {children}
    </PublicShellLayout>
  );
}
