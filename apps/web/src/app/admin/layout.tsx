import Link from "next/link";

import type { ReactNode } from "react";

import { ExportNotifications } from "@/components/exports/pdf-export";
import { PublicShellLayout } from "@/components/shells/public-shell-layout";
import { AdminShellLayout } from "@/components/shells/zone-shell-layouts";
import { buttonClasses } from "@/components/ui/button";
import { PermissionDenied } from "@/components/ui/feedback";
import { checkAdminZoneAccess } from "@/lib/zone-guards";

export default async function AdminZoneLayout({ children }: Readonly<{ children: ReactNode }>) {
  const access = await checkAdminZoneAccess();

  if (!access.allowed) {
    return (
      <PublicShellLayout viewerEmail={null}>
        <div className="mx-auto max-w-xl py-10">
          <PermissionDenied
            whoCanSee={access.whoCanSee}
            action={
              <Link href={access.backHref} className={buttonClasses("secondary", "sm")}>
                Go back
              </Link>
            }
          />
        </div>
      </PublicShellLayout>
    );
  }

  return (
    <AdminShellLayout viewerEmail={access.data.viewer.email} campusName={access.data.campusName}>
      <ExportNotifications />
      {children}
    </AdminShellLayout>
  );
}
