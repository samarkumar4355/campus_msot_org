import Link from "next/link";

import { isFreshAuth } from "@campus-msot/core/auth";
import {
  ADMIN_TITLE_LABELS,
  listAdminGrants,
  listHqCampusOptions,
  searchAssignableStudents,
  type AdminGrantRow,
  type AdminGrantState,
} from "@campus-msot/core/dal";

import { AssignStudentForm, InviteStaffForm, RevokeForm, TitleForm } from "./admin-forms";

import type { Metadata } from "next";
import type { ReactNode } from "react";

import { ExportMenu } from "@/components/exports/export-menu";
import { buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { Notice } from "@/components/ui/notice";
import { StatusChip } from "@/components/ui/status-chip";
import { formatAbsolute } from "@/lib/format-time";
import { readHqCampusFilter } from "@/lib/hq-campus-filter";
import { checkHqZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Admins · Mirai HQ",
  robots: { index: false, follow: false },
};

const SAVED: Record<string, string> = {
  assigned: "Campus admin assigned. They can open /admin on their next request.",
  invited: "Invitation sent. The grant becomes usable once they accept it.",
  granted: "Existing account granted campus-admin access and notified by email.",
  revoked: "Grant revoked.",
  title: "Title changed.",
};

const STATE_CHIP: Record<
  AdminGrantState,
  { tone: "success" | "info" | "warning" | "neutral"; label: string }
> = {
  active: { tone: "success", label: "Active" },
  invite_pending: { tone: "info", label: "Invite pending" },
  invite_expired: { tone: "warning", label: "Invite expired" },
  revoked: { tone: "neutral", label: "Revoked" },
};

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-4 rounded-card border border-border-subtle bg-card-bg p-5"
    >
      <h2 id={id} className="text-xl font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function GrantCard({ grant, isSelf }: { grant: AdminGrantRow; isSelf: boolean }) {
  const chip = STATE_CHIP[grant.state];
  return (
    <li className="flex flex-col gap-3 p-4" data-testid="grant-row">
      <div className="flex flex-col gap-1">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          {grant.name}
          <StatusChip tone="info" size="sm">
            {ADMIN_TITLE_LABELS[grant.title]}
          </StatusChip>
          <StatusChip tone={chip.tone} size="sm">
            {chip.label}
          </StatusChip>
        </p>
        <p className="text-sm text-text-muted">
          {grant.email} · {grant.campusLabel} · {grant.kind === "student" ? "Student" : "Staff"} ·
          granted {formatAbsolute(grant.grantedAt)}
          {grant.grantedByName ? ` by ${grant.grantedByName}` : ""}
        </p>
        {grant.state === "invite_expired" ? (
          <p className="text-sm text-warning-fg">
            The invitation link expired. Revoke this grant and invite them again to send a new link.
          </p>
        ) : null}
      </div>
      {isSelf ? (
        <p className="text-sm text-text-muted">
          This is your own grant. Another Super Admin must change it.
        </p>
      ) : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-6">
          <TitleForm
            grantId={grant.grantId}
            current={grant.title}
            kind={grant.kind}
            personName={grant.name}
          />
          <details className="rounded-control border border-border-subtle p-3 sm:min-w-72">
            <summary className="cursor-pointer text-sm font-medium text-danger-fg">
              Revoke {grant.name}…
            </summary>
            <div className="pt-3">
              <p className="mb-2 text-sm text-text-muted">
                {grant.kind === "student"
                  ? "Their student account and profile stay; /admin access ends immediately."
                  : "With no other grant, their staff account is disabled and signed out everywhere."}
              </p>
              <RevokeForm grantId={grant.grantId} personName={grant.name} />
            </div>
          </details>
        </div>
      )}
    </li>
  );
}

export default async function HqAdminsPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; history?: string; assignCampus?: string; q?: string }>;
}) {
  const access = await checkHqZoneAccess();
  if (!access.allowed) return null;
  const { scope, viewer } = access.data;
  const query = await searchParams;

  const options = await listHqCampusOptions(scope);
  const selected = await readHqCampusFilter(options);
  const showHistory = query.history === "1";
  const [grants, history] = await Promise.all([
    listAdminGrants(scope, { campusId: selected?.id ?? null }),
    showHistory
      ? listAdminGrants(scope, { campusId: selected?.id ?? null, history: true })
      : Promise.resolve([]),
  ]);

  const assignCampus = options.find((o) => o.id === query.assignCampus) ?? selected ?? null;
  const q = typeof query.q === "string" ? query.q.trim().slice(0, 100) : "";
  const results =
    assignCampus && q.length >= 2
      ? await searchAssignableStudents(scope, { campusId: assignCampus.id, q })
      : [];
  const fresh = isFreshAuth(viewer.session, 15);
  const saved = query.saved ? SAVED[query.saved] : undefined;
  const campusOptions = options.map((o) => ({ value: o.id, label: o.label }));

  return (
    <div className="flex flex-col gap-6">
      <ExportMenu
        csvLabel="Export active admins CSV"
        csvHref={`/api/v1/exports/admins.csv${selected ? `?campusId=${selected.id}` : ""}`}
      />
      {showHistory ? (
        <ExportMenu
          csvLabel="Export admin history CSV"
          csvHref={`/api/v1/exports/admins.csv?history=true${selected ? `&campusId=${selected.id}` : ""}`}
        />
      ) : null}
      <div>
        <p className="text-sm text-text-muted">Mirai HQ · People</p>
        <h1 className="text-2xl font-semibold">Campus admins</h1>
        <p className="text-sm text-text-muted">
          One active campus-admin grant per person. Students of a campus can be its President or VP;
          staff are invited by email. Every change needs a recent sign-in and is audited.
        </p>
      </div>

      {saved ? <Notice>{saved}</Notice> : null}
      {!fresh ? (
        <Notice tone="info">
          Role changes need a sign-in within the last 15 minutes. You will be asked to{" "}
          <Link href="/reauth?next=%2Fhq%2Fadmins" className="underline">
            confirm your identity
          </Link>{" "}
          when you save.
        </Notice>
      ) : null}

      <Section id="grants-heading" title={`Active grants${selected ? ` · ${selected.label}` : ""}`}>
        {grants.length === 0 ? (
          <EmptyState
            title="No active campus admins"
            description="Assign a student or invite staff below."
            action={null}
          />
        ) : (
          <ul className="flex flex-col divide-y divide-border-subtle rounded-card border border-border-subtle">
            {grants.map((g) => (
              <GrantCard key={g.grantId} grant={g} isSelf={g.userId === viewer.userId} />
            ))}
          </ul>
        )}
      </Section>

      <Section id="assign-student-heading" title="Assign a student (President or VP)">
        <form method="get" action="/hq/admins" className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="assign-campus" className="text-sm font-medium">
              Campus
            </label>
            <select
              id="assign-campus"
              name="assignCampus"
              defaultValue={assignCampus?.id ?? ""}
              className="h-10 rounded-control border border-border-strong bg-surface px-3 text-sm"
            >
              <option value="">Choose a campus</option>
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex min-w-56 flex-1 flex-col gap-1">
            <label htmlFor="assign-q" className="text-sm font-medium">
              Search active students
            </label>
            <input
              id="assign-q"
              name="q"
              type="search"
              defaultValue={q}
              placeholder="Name, roll number or email"
              className="h-10 rounded-control border border-border-strong bg-surface px-3 text-sm"
            />
          </div>
          <button type="submit" className={buttonClasses("secondary", "md")}>
            Search
          </button>
        </form>
        {assignCampus && q.length >= 2 ? (
          results.length === 0 ? (
            <p className="text-sm text-text-muted" role="status">
              No active student of {assignCampus.label} matches “{q}”.
            </p>
          ) : (
            <ul
              aria-label={`Students of ${assignCampus.label} matching ${q}`}
              className="flex flex-col divide-y divide-border-subtle rounded-card border border-border-subtle"
            >
              {results.map((s) => (
                <li
                  key={s.studentId}
                  className="flex flex-col gap-2 p-3"
                  data-testid="student-result"
                >
                  <p className="font-medium">
                    {s.fullName}
                    <span className="ml-2 text-sm font-normal text-text-muted">
                      {s.rollNo} · {s.officialEmail}
                    </span>
                  </p>
                  {!s.hasAccount ? (
                    <p className="text-sm text-text-muted">
                      Not activated yet, so they cannot hold a grant.
                    </p>
                  ) : s.existingGrantCampus ? (
                    <p className="text-sm text-text-muted">
                      Already an admin at {s.existingGrantCampus}. Revoke that grant first.
                    </p>
                  ) : (
                    <AssignStudentForm
                      campusId={assignCampus.id}
                      studentId={s.studentId}
                      studentName={s.fullName}
                    />
                  )}
                </li>
              ))}
            </ul>
          )
        ) : (
          <p className="text-sm text-text-muted">
            Choose a campus and type at least two characters.
          </p>
        )}
      </Section>

      <Section
        id="invite-staff-heading"
        title="Invite staff (Campus Manager or Faculty Coordinator)"
      >
        <InviteStaffForm campuses={campusOptions} defaultCampusId={selected?.id ?? null} />
      </Section>

      <Section id="history-heading" title="History">
        {showHistory ? (
          history.length === 0 ? (
            <p className="text-sm text-text-muted">No revoked grants yet.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border-subtle rounded-card border border-border-subtle">
              {history.map((g) => (
                <li key={g.grantId} className="flex flex-col gap-1 p-3" data-testid="history-row">
                  <p className="font-medium">
                    {g.name} · {ADMIN_TITLE_LABELS[g.title]} · {g.campusLabel}
                  </p>
                  <p className="text-sm text-text-muted">
                    Granted {formatAbsolute(g.grantedAt)}
                    {g.grantedByName ? ` by ${g.grantedByName}` : ""}; revoked{" "}
                    {g.revokedAt ? formatAbsolute(g.revokedAt) : ""}
                    {g.revokedByName ? ` by ${g.revokedByName}` : ""}
                    {g.reason ? ` — “${g.reason}”` : ""}
                  </p>
                </li>
              ))}
            </ul>
          )
        ) : (
          <Link href="/hq/admins?history=1" className="text-sm text-accent-text underline">
            Show revoked grants
          </Link>
        )}
      </Section>
    </div>
  );
}
