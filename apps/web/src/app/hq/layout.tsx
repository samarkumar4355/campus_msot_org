import Link from "next/link";

import { listHqCampusOptions } from "@campus-msot/core/dal";

import type { ReactNode } from "react";

import { ExportNotifications } from "@/components/exports/pdf-export";
import { PublicShellLayout } from "@/components/shells/public-shell-layout";
import { HqShellLayout } from "@/components/shells/zone-shell-layouts";
import { buttonClasses } from "@/components/ui/button";
import { PermissionDenied } from "@/components/ui/feedback";
import { readHqCampusFilter } from "@/lib/hq-campus-filter";
import { checkHqZoneAccess } from "@/lib/zone-guards";

export default async function HqZoneLayout({ children }: Readonly<{ children: ReactNode }>) {
  const access = await checkHqZoneAccess();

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

  // Campus selector options come from the DB (P7-AC-5); archived campuses are not selectable.
  const options = await listHqCampusOptions(access.data.scope);
  const selected = await readHqCampusFilter(options);

  return (
    <HqShellLayout
      viewerEmail={access.data.viewer.email}
      campusOptions={options.map((o) => ({ id: o.id, label: o.label }))}
      selectedCampusId={selected?.id ?? null}
    >
      <ExportNotifications />
      {children}
    </HqShellLayout>
  );
}
