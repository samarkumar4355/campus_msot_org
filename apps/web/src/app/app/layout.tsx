import Link from "next/link";

import { scopeFor } from "@campus-msot/core/authz";
import { getUnreadNotificationCount } from "@campus-msot/core/notifications";

import type { ReactNode } from "react";

import { PublicShellLayout } from "@/components/shells/public-shell-layout";
import { MemberShellLayout } from "@/components/shells/zone-shell-layouts";
import { buttonClasses } from "@/components/ui/button";
import { PermissionDenied } from "@/components/ui/feedback";
import { checkMemberIdentity, getRequestPathname } from "@/lib/zone-guards";

export default async function MemberZoneLayout({
  children,
  modal,
}: Readonly<{ children: ReactNode; modal: ReactNode }>) {
  const access = await checkMemberIdentity(await getRequestPathname("/app"));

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

  const unread = await getUnreadNotificationCount(
    await scopeFor(access.data.viewer, "profile", "read"),
  );
  return (
    <MemberShellLayout viewerEmail={access.data.viewer.email} unreadNotifications={unread}>
      {children}
      {modal}
    </MemberShellLayout>
  );
}
