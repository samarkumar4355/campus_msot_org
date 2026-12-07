import Link from "next/link";

import { isFreshAuth } from "@campus-msot/core/auth";
import {
  getHqSettingsView,
  listEmailDomains,
  listHqCampusOptions,
  type EmailDomainRow,
} from "@campus-msot/core/dal";

import {
  AccessForm,
  AddDomainForm,
  DomainActiveForm,
  RateLimitsForm,
  SecurityForm,
  StalenessForm,
} from "./settings-forms";

import type { Metadata } from "next";
import type { ReactNode } from "react";

import { EmptyState } from "@/components/ui/feedback";
import { Notice } from "@/components/ui/notice";
import { StatusChip } from "@/components/ui/status-chip";
import { formatAbsolute } from "@/lib/format-time";
import { checkHqZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Settings · Mirai HQ",
  robots: { index: false, follow: false },
};

const SAVED: Record<string, string> = {
  domains: "Email domains updated.",
  access: "Access settings saved.",
  staleness: "Staleness thresholds saved.",
  "rate-limits": "Rate limits saved. They apply from the next request.",
  security: "Security settings saved.",
};

function Section({
  id,
  title,
  description,
  meta,
  children,
}: {
  id: string;
  title: string;
  description: ReactNode;
  meta?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className="flex scroll-mt-24 flex-col gap-4 rounded-card border border-border-subtle bg-card-bg p-5"
    >
      <div className="flex flex-col gap-1">
        <h2 id={`${id}-heading`} className="text-xl font-semibold">
          {title}
        </h2>
        <p className="text-sm text-text-muted">{description}</p>
        {meta ? <p className="text-xs text-text-muted">{meta}</p> : null}
      </div>
      {children}
    </section>
  );
}

/** "Default: … · Last changed by … on …" for one or more settings. */
function SettingMeta({
  defaults,
  details,
}: {
  defaults: string;
  details: readonly { isDefault: boolean; updatedAt: Date | null; updatedByName: string | null }[];
}) {
  const changed = details
    .filter((d) => !d.isDefault && d.updatedAt)
    .sort((a, b) => b.updatedAt!.getTime() - a.updatedAt!.getTime())[0];
  return (
    <span data-testid="setting-meta">
      Default: {defaults} ·{" "}
      {changed
        ? `Last changed ${formatAbsolute(changed.updatedAt!)}${changed.updatedByName ? ` by ${changed.updatedByName}` : " (seed or system)"}`
        : "Using the default"}
    </span>
  );
}

function DomainList({
  rows,
  kind,
}: {
  rows: readonly EmailDomainRow[];
  kind: "student" | "staff";
}) {
  const list = rows.filter((r) => r.kind === kind);
  if (list.length === 0) {
    return (
      <EmptyState
        title={`No ${kind} domains yet`}
        description={
          kind === "student"
            ? "Students cannot activate until at least one student domain is active."
            : "Staff invitations then need an audited exception."
        }
        action={null}
      />
    );
  }
  return (
    <ul
      aria-label={`${kind === "student" ? "Student" : "Staff"} email domains`}
      className="flex flex-col divide-y divide-border-subtle rounded-card border border-border-subtle"
    >
      {list.map((d) => (
        <li
          key={d.id}
          className="flex flex-wrap items-center justify-between gap-3 p-3"
          data-testid="domain-row"
        >
          <div className="flex flex-col gap-1">
            <p className="flex flex-wrap items-center gap-2 font-medium">
              {d.domain}
              <StatusChip tone={d.active ? "success" : "neutral"} size="sm">
                {d.active ? "Active" : "Deactivated"}
              </StatusChip>
            </p>
            <p className="text-sm text-text-muted">
              {d.campusHintLabel ? `Campus hint: ${d.campusHintLabel}` : "No campus hint"} · updated{" "}
              {formatAbsolute(d.updatedAt)}
            </p>
          </div>
          <DomainActiveForm domainId={d.id} domain={d.domain} active={d.active} />
        </li>
      ))}
    </ul>
  );
}

export default async function HqSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string }>;
}) {
  const access = await checkHqZoneAccess();
  if (!access.allowed) return null;
  const { scope, viewer } = access.data;
  const query = await searchParams;

  const [view, domains, campuses] = await Promise.all([
    getHqSettingsView(scope),
    listEmailDomains(scope),
    listHqCampusOptions(scope),
  ]);
  const campusOptions = campuses.map((c) => ({ value: c.id, label: c.label }));
  const fresh = isFreshAuth(viewer.session, 15);
  const saved = query.saved ? SAVED[query.saved] : undefined;
  const rate = view["rateLimits.auth"];
  const staleness = view["sync.stalenessThresholds"];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-sm text-text-muted">Mirai HQ · Global controls</p>
        <h1 className="text-2xl font-semibold">Settings</h1>
        <p className="text-sm text-text-muted">
          Every value is validated on the server, needs a recent sign-in, and is recorded in the
          audit log with its before and after values.
        </p>
      </div>

      {saved ? <Notice>{saved}</Notice> : null}
      {!fresh ? (
        <Notice tone="info">
          Saving needs a sign-in within the last 15 minutes. You will be asked to{" "}
          <Link href="/reauth?next=%2Fhq%2Fsettings" className="underline">
            confirm your identity
          </Link>{" "}
          when you save.
        </Notice>
      ) : null}

      <Section
        id="domains"
        title="Email domains"
        description="Students can activate only with an active student domain; staff invitations go to active staff domains (or an audited exception). The real domains await owner confirmation (OQ-01)."
      >
        <div className="flex flex-col gap-3">
          <h3 className="text-base font-semibold">Student domains</h3>
          <DomainList rows={domains} kind="student" />
          <details className="rounded-control border border-border-subtle p-3">
            <summary className="cursor-pointer text-sm font-medium text-accent-text">
              Add a student domain
            </summary>
            <div className="pt-3">
              <AddDomainForm kind="student" campuses={campusOptions} />
            </div>
          </details>
        </div>
        <div className="flex flex-col gap-3">
          <h3 className="text-base font-semibold">Staff domains</h3>
          <DomainList rows={domains} kind="staff" />
          <details className="rounded-control border border-border-subtle p-3">
            <summary className="cursor-pointer text-sm font-medium text-accent-text">
              Add a staff domain
            </summary>
            <div className="pt-3">
              <AddDomainForm kind="staff" campuses={campusOptions} />
            </div>
          </details>
        </div>
      </Section>

      <Section
        id="access"
        title="Access"
        description="How widely students may read across campuses (DS-3). Campus admins and HQ are not affected."
        meta={
          <SettingMeta
            defaults="cross-campus directory on; leaderboards by cohort"
            details={[view["directory.crossCampus"], view["leaderboard.studentScope"]]}
          />
        }
      >
        <AccessForm
          crossCampus={view["directory.crossCampus"].value}
          studentScope={view["leaderboard.studentScope"].value}
        />
      </Section>

      <Section
        id="staleness"
        title="Data staleness"
        description="When synced (API) or manually verified platform data is labelled stale. Platform sync and manual stats use it once they arrive (Phases 11 and 14)."
        meta={<SettingMeta defaults="API 72 hours; manual 45 days" details={[staleness]} />}
      >
        <StalenessForm
          apiHours={staleness.value.apiHours}
          manualDays={staleness.value.manualDays}
        />
      </Section>

      <Section
        id="rate-limits"
        title="Sign-in and activation rate limits"
        description="Fixed windows shared by every app instance (plan.md §10.1 item 8). Used by sign-in, password reset and student activation from the next request."
        meta={
          <SettingMeta
            defaults="sign-in 5/15 min per email and 30/15 min per IP; activation 5/h per email and 20/h per IP; reset 3/h; 5 roll-number attempts"
            details={[rate]}
          />
        }
      >
        <RateLimitsForm values={rate.value} />
      </Section>

      <Section
        id="security"
        title="Security"
        description="TOTP is always mandatory for Super Admins. Here HQ can also require it for campus admins."
        meta={
          <SettingMeta
            defaults="not required for campus admins"
            details={[view["security.requireMfaForCampusAdmins"]]}
          />
        }
      >
        <SecurityForm requireMfa={view["security.requireMfaForCampusAdmins"].value} />
      </Section>

      <Section
        id="landing-cards"
        title="Landing page cards"
        description="Configure the active highlight cards shown on the public Campus MSOT landing page."
      >
        <div>
          <Link
            href="/hq/settings/landing"
            className="text-sm font-medium text-accent-text underline"
          >
            Manage landing cards →
          </Link>
        </div>
      </Section>

      <Section
        id="privacy"
        title="Field privacy"
        description="Control the minimum audience required to view each registered field within the registry's hard maximums."
      >
        <div>
          <Link
            href="/hq/settings/privacy"
            className="text-sm font-medium text-accent-text underline"
          >
            Manage field privacy →
          </Link>
        </div>
      </Section>

      <p className="text-sm text-text-muted">
        Scoring configuration lives in{" "}
        <Link href="/hq/readiness/config" className="text-accent-text underline">
          Readiness configuration
        </Link>
        .
      </p>
    </div>
  );
}
