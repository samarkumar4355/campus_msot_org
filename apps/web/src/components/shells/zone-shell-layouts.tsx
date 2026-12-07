"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { ADMIN_NAV } from "./nav-config";

import type { ReactNode } from "react";

import {
  HqCampusSelector,
  type HqCampusSelectorOption,
} from "@/components/shells/hq-campus-selector";
import { AdminShell, HqShell, MemberShell } from "@/components/shells/shells";
import { buttonClasses } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/form";
import { logoutAction } from "@/lib/auth-actions";

function AccountControls({ email, settingsHref }: { email: string; settingsHref?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="max-w-48 truncate text-sm text-text-muted" title={email}>
        {email}
      </span>
      {settingsHref ? (
        <Link href={settingsHref} className={buttonClasses("ghost", "sm")}>
          Settings
        </Link>
      ) : null}
      <form action={logoutAction}>
        <SubmitButton variant="secondary" size="sm">
          Sign out
        </SubmitButton>
      </form>
    </div>
  );
}

export function MemberShellLayout({
  viewerEmail,
  unreadNotifications = 0,
  children,
}: {
  viewerEmail: string;
  unreadNotifications?: number;
  children: ReactNode;
}) {
  const pathname = usePathname();
  return (
    <MemberShell
      pathname={pathname}
      account={
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/app/notifications"
            aria-label={`Notifications ${unreadNotifications} unread`}
            className={buttonClasses("ghost", "sm")}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="size-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
            </svg>
            <span>Notifications {unreadNotifications}</span>
          </Link>
          <AccountControls email={viewerEmail} settingsHref="/app/me/settings" />
        </div>
      }
    >
      {children}
    </MemberShell>
  );
}

export function AdminShellLayout({
  viewerEmail,
  campusName,
  children,
}: {
  viewerEmail: string;
  campusName: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  return (
    <AdminShell
      nav={ADMIN_NAV}
      pathname={pathname}
      campusName={campusName}
      account={<AccountControls email={viewerEmail} />}
    >
      {children}
    </AdminShell>
  );
}

export function HqShellLayout({
  viewerEmail,
  campusOptions,
  selectedCampusId,
  children,
}: {
  viewerEmail: string;
  campusOptions: readonly HqCampusSelectorOption[];
  selectedCampusId: string | null;
  children: ReactNode;
}) {
  const pathname = usePathname();
  return (
    <HqShell
      pathname={pathname}
      campusSelector={<HqCampusSelector options={campusOptions} selectedId={selectedCampusId} />}
      account={<AccountControls email={viewerEmail} />}
    >
      {children}
    </HqShell>
  );
}
