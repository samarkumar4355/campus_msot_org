"use client";

import type { ShellSampleId } from "../samples";
import type { ReactNode } from "react";

import {
  ADMIN_NAV,
  HQ_NAV,
  MEMBER_NAV,
  PUBLIC_NAV,
  type NavItem,
} from "@/components/shells/nav-config";
import { AdminShell, HqShell, MemberShell, PublicShell } from "@/components/shells/shells";
import { EmptyState, StatTile } from "@/components/ui/feedback";
import { Select } from "@/components/ui/fields";
import { ThemeToggle } from "@/components/ui/theme-toggle";

/** One live sample entry pointing at this page, so the active (aria-current) state is visible. */
function withSample(pathname: string, items: readonly NavItem[]): NavItem[] {
  return [
    {
      id: "dev-sample",
      label: "This page",
      href: pathname,
      status: "live",
      deliveredBy: "DEV SAMPLE",
    },
    ...items,
  ];
}

function SampleContent({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-6">
      {children}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <StatTile label="Sample metric" value={42} description="DEV SAMPLE" />
        <StatTile label="Another metric" value={null} description="DEV SAMPLE" />
        <StatTile label="Third metric" value={7} unit="items" description="DEV SAMPLE" />
      </div>
      <EmptyState
        title="Nothing here yet (DEV SAMPLE)"
        description="Real content arrives with the phase that builds this zone."
        action={<ThemeToggle />}
      />
    </div>
  );
}

export function ShellPreview({
  shell,
  pathname,
  children,
}: {
  shell: ShellSampleId;
  pathname: string;
  children: ReactNode;
}) {
  const content = <SampleContent>{children}</SampleContent>;
  switch (shell) {
    case "public":
      return (
        <PublicShell pathname={pathname} includePlanned nav={withSample(pathname, PUBLIC_NAV)}>
          {content}
        </PublicShell>
      );
    case "member":
      return (
        <MemberShell
          pathname={pathname}
          includePlanned
          nav={withSample(pathname, MEMBER_NAV).slice(0, 5)}
          account={<ThemeToggle />}
        >
          {content}
        </MemberShell>
      );
    case "admin":
      return (
        <AdminShell
          pathname={pathname}
          includePlanned
          nav={withSample(pathname, ADMIN_NAV)}
          campusName="Campus A (DEV SAMPLE)"
        >
          {content}
        </AdminShell>
      );
    case "hq":
      return (
        <HqShell
          pathname={pathname}
          includePlanned
          nav={withSample(pathname, HQ_NAV)}
          campusSelector={
            <Select
              name="campus"
              label="Campus"
              className="flex-row items-center gap-2"
              options={[
                { value: "all", label: "All campuses" },
                { value: "a", label: "Campus A (DEV SAMPLE)" },
              ]}
              defaultValue="all"
            />
          }
        >
          {content}
        </HqShell>
      );
  }
}
