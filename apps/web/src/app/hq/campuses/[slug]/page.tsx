import Link from "next/link";
import { notFound } from "next/navigation";

import {
  getCampusYearMap,
  getHqCampusBySlug,
  listHqCampusBatches,
  listHqCampusSections,
  listHqPrograms,
  listHqSessions,
  proposeSessionCurrent,
  type HqBatchRow,
  type HqSessionRow,
} from "@campus-msot/core/dal";

import {
  BatchForm,
  CampusForm,
  CampusStatusForm,
  SectionCreateForm,
  SectionDeleteForm,
  SectionRenameForm,
  SessionForm,
  SetCurrentSessionForm,
  YearSetForm,
} from "../campus-forms";
import { CampusTabs, type CampusTab } from "../campus-tabs";

import type { Metadata } from "next";
import type { ReactNode } from "react";

import { ExportMenu } from "@/components/exports/export-menu";
import { buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { Notice } from "@/components/ui/notice";
import { StatusChip } from "@/components/ui/status-chip";
import { checkHqZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Campus · Mirai HQ",
  robots: { index: false, follow: false },
};

const TABS: readonly CampusTab[] = ["sessions", "batches", "sections", "year-map"];
const SAVED_MESSAGES: Record<string, string> = {
  created: "Campus created. Add batches and sections below.",
  details: "Campus details saved.",
  status: "Campus status updated.",
  session: "Academic session saved.",
  current: "Session marked current and the year-of-study map updated.",
  batch: "Batch saved.",
  year: "Year of study saved.",
  section: "Section saved.",
  "section-deleted": "Section deleted.",
};
const STATUS_TONE = { active: "success", inactive: "neutral", archived: "warning" } as const;

function Card({ title, children, id }: { title: string; children: ReactNode; id: string }) {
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

function Disclosure({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <details className="rounded-control border border-border-subtle p-3">
      <summary className="cursor-pointer text-sm font-medium text-accent-text">{summary}</summary>
      <div className="pt-3">{children}</div>
    </details>
  );
}

export default async function HqCampusPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ tab?: string; saved?: string; propose?: string }>;
}) {
  const access = await checkHqZoneAccess();
  if (!access.allowed) return null;
  const { scope } = access.data;
  const { slug } = await params;
  const query = await searchParams;

  const campus = await getHqCampusBySlug(scope, slug);
  if (!campus) notFound();

  const [sessions, programs, batches, sections, yearMap] = await Promise.all([
    listHqSessions(scope),
    listHqPrograms(scope),
    listHqCampusBatches(scope, campus.id),
    listHqCampusSections(scope, campus.id),
    getCampusYearMap(scope, campus.id),
  ]);
  const proposeId = sessions.some((s) => s.id === query.propose && !s.isCurrent)
    ? query.propose
    : undefined;
  const proposal = proposeId ? await proposeSessionCurrent(scope, proposeId) : null;

  const archived = campus.status === "archived";
  const label = campus.displayLabel ?? campus.name;
  const tab = TABS.find((t) => t === query.tab) ?? "sessions";
  const saved = query.saved ? SAVED_MESSAGES[query.saved] : undefined;
  const yearOf = (batchId: string, sessionId: string) =>
    yearMap.find((y) => y.batchId === batchId && y.sessionId === sessionId)?.yearOfStudy;

  const sessionsPanel = (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-text-muted">
        Academic sessions are shared by every campus. Marking a session current proposes each active
        batch’s next year of study; nothing changes until you confirm.
      </p>
      {sessions.length === 0 ? (
        <EmptyState
          title="No academic sessions yet"
          description="Add the first session below."
          action={null}
        />
      ) : (
        <ul className="flex flex-col divide-y divide-border-subtle rounded-card border border-border-subtle">
          {sessions.map((s: HqSessionRow) => (
            <li key={s.id} className="flex flex-col gap-2 p-3" data-testid="session-row">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {s.label}
                  <span className="text-sm font-normal text-text-muted">
                    {s.startsOn} → {s.endsOn}
                  </span>
                  {s.isCurrent ? (
                    <StatusChip tone="info" size="sm">
                      Current
                    </StatusChip>
                  ) : null}
                </p>
                {!s.isCurrent && !archived ? (
                  <Link
                    href={`/hq/campuses/${campus.slug}?tab=sessions&propose=${s.id}#propose`}
                    className={buttonClasses("secondary", "sm")}
                  >
                    Mark {s.label} current…
                  </Link>
                ) : null}
              </div>
              {!archived ? (
                <Disclosure summary={`Edit ${s.label}`}>
                  <SessionForm returnSlug={campus.slug} session={s} />
                </Disclosure>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {proposal ? (
        <section
          id="propose"
          aria-labelledby="propose-heading"
          className="flex flex-col gap-3 rounded-card border border-info-border bg-info-bg/40 p-4"
        >
          <h3 id="propose-heading" className="text-lg font-semibold">
            Review: make {proposal.session.label} the current session
          </h3>
          <p className="text-sm text-text-muted">
            {proposal.previous
              ? `${proposal.previous.label} stops being current.`
              : "No session is current right now."}{" "}
            The proposed years cover every campus’s active batches. Untick or edit any row before
            confirming.
          </p>
          <SetCurrentSessionForm proposal={proposal} returnSlug={campus.slug} />
          <Link href={`/hq/campuses/${campus.slug}?tab=sessions`} className="text-sm underline">
            Cancel
          </Link>
        </section>
      ) : null}
      {!archived ? (
        <Disclosure summary="Add an academic session">
          <SessionForm returnSlug={campus.slug} />
        </Disclosure>
      ) : null}
    </div>
  );

  const batchesPanel = (
    <div className="flex flex-col gap-4">
      {batches.length === 0 ? (
        <EmptyState title="No batches yet" description="Add the first batch below." action={null} />
      ) : (
        <ul className="flex flex-col divide-y divide-border-subtle rounded-card border border-border-subtle">
          {batches.map((b: HqBatchRow) => (
            <li key={b.id} className="flex flex-col gap-2 p-3" data-testid="batch-row">
              <p className="flex flex-wrap items-center gap-2 font-medium">
                {b.label}
                <StatusChip tone={b.status === "active" ? "success" : "neutral"} size="sm">
                  {b.status}
                </StatusChip>
                <span className="text-sm font-normal text-text-muted">
                  {b.programCode ?? "No program"} · {b.sectionCount} section
                  {b.sectionCount === 1 ? "" : "s"} · {b.activeEnrolmentCount} enrolled
                </span>
              </p>
              {!archived ? (
                <Disclosure summary={`Edit batch ${b.label}`}>
                  <BatchForm
                    campusId={campus.id}
                    returnSlug={campus.slug}
                    programs={programs}
                    batch={b}
                  />
                </Disclosure>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {!archived ? (
        <Disclosure summary="Add a batch">
          <BatchForm campusId={campus.id} returnSlug={campus.slug} programs={programs} />
        </Disclosure>
      ) : null}
    </div>
  );

  const sectionsPanel = (
    <div className="flex flex-col gap-4">
      {sections.length === 0 ? (
        <EmptyState
          title="No sections yet"
          description={
            batches.length === 0
              ? "Add a batch first, then its sections."
              : "Add the first section below."
          }
          action={null}
        />
      ) : (
        <ul className="flex flex-col divide-y divide-border-subtle rounded-card border border-border-subtle">
          {sections.map((s) => (
            <li key={s.id} className="flex flex-col gap-2 p-3" data-testid="section-row">
              <p className="font-medium">
                {s.batchLabel} · Section {s.code}
                <span className="ml-2 text-sm font-normal text-text-muted">
                  {s.activeEnrolmentCount} enrolled
                </span>
              </p>
              {!archived ? (
                <div className="flex flex-wrap items-end gap-4">
                  <SectionRenameForm section={s} returnSlug={campus.slug} />
                  {s.totalEnrolmentCount === 0 ? (
                    <SectionDeleteForm section={s} returnSlug={campus.slug} />
                  ) : (
                    <p className="text-sm text-text-muted">
                      Has enrolment history, so it can be renamed but not deleted.
                    </p>
                  )}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {!archived && batches.length > 0 ? (
        <Disclosure summary="Add a section">
          <SectionCreateForm campusId={campus.id} returnSlug={campus.slug} batches={batches} />
        </Disclosure>
      ) : null}
    </div>
  );

  const yearMapPanel = (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-text-muted">
        Year of study is stored per batch and session, so it never drifts and needs no code change
        when a new session starts.
      </p>
      {batches.length === 0 || sessions.length === 0 ? (
        <EmptyState
          title="Nothing to map yet"
          description="Add a batch and an academic session first."
          action={null}
        />
      ) : (
        <div className="overflow-x-auto rounded-card border border-border-subtle">
          <table className="w-full text-sm">
            <caption className="sr-only">Year of study by batch and session</caption>
            <thead className="bg-surface-sunken text-left">
              <tr>
                <th scope="col" className="p-2">
                  Batch
                </th>
                {sessions.map((s) => (
                  <th key={s.id} scope="col" className="p-2">
                    {s.label}
                    {s.isCurrent ? " (current)" : ""}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {batches.map((b) => (
                <tr key={b.id} className="border-t border-border-subtle">
                  <th scope="row" className="p-2 text-left font-medium">
                    {b.label}
                  </th>
                  {sessions.map((s) => (
                    <td key={s.id} className="p-2">
                      {yearOf(b.id, s.id) ? `Year ${yearOf(b.id, s.id)}` : "—"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!archived && batches.length > 0 && sessions.length > 0 ? (
        <Disclosure summary="Set a year of study">
          <YearSetForm returnSlug={campus.slug} batches={batches} sessions={sessions} />
        </Disclosure>
      ) : null}
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap gap-3">
        {["sessions", "programs", "batches", "sections", "year-map"].map((key) => (
          <ExportMenu
            key={key}
            csvLabel={`Export ${key} CSV`}
            csvHref={`/api/v1/exports/${key}.csv${["batches", "sections", "year-map"].includes(key) ? `?campusId=${campus.id}` : ""}`}
          />
        ))}
      </div>

      <div className="flex flex-col gap-1">
        <Link href="/hq/campuses" className="text-sm text-accent-text underline">
          ← All campuses
        </Link>
        <h1 className="flex flex-wrap items-center gap-3 text-2xl font-semibold">
          {label}
          <StatusChip tone={STATUS_TONE[campus.status]}>{campus.status}</StatusChip>
        </h1>
        <p className="text-sm text-text-muted">
          /{campus.slug} · {campus.studentCount} students ({campus.activeStudentCount} active or
          invited) · {campus.activeAdminCount} active admin grant
          {campus.activeAdminCount === 1 ? "" : "s"}
        </p>
      </div>

      {saved ? <Notice>{saved}</Notice> : null}
      {archived ? (
        <Notice tone="warning">
          This campus is archived: it is read-only, hidden from public pages and selectors. Restore
          it to make changes.
        </Notice>
      ) : null}

      {!archived ? (
        <Card title="Campus details" id="campus-details-heading">
          <CampusForm
            slugLocked={campus.studentCount > 0}
            campus={{
              id: campus.id,
              name: campus.name,
              slug: campus.slug,
              displayLabel: campus.displayLabel,
              city: campus.city,
              state: campus.state,
              description: campus.description,
              status: campus.status,
            }}
          />
        </Card>
      ) : null}

      <Card title="Status" id="campus-status-heading">
        <div className="flex flex-col gap-4">
          {campus.status === "active" ? (
            <div className="flex flex-col gap-1">
              <p className="text-sm text-text-muted">
                Deactivating hides the campus from public pages; its data stays.
              </p>
              <CampusStatusForm
                campusId={campus.id}
                intent="deactivate"
                label="Deactivate campus"
              />
            </div>
          ) : null}
          {campus.status === "inactive" ? (
            <CampusStatusForm
              campusId={campus.id}
              intent="activate"
              label="Activate campus"
              variant="primary"
            />
          ) : null}
          {campus.status === "archived" ? (
            <CampusStatusForm
              campusId={campus.id}
              intent="restore"
              label="Restore campus (as inactive)"
            />
          ) : (
            <div className="flex flex-col gap-2" data-testid="archive-panel">
              <h3 className="text-base font-semibold">Archive</h3>
              {campus.activeStudentCount > 0 || campus.activeAdminCount > 0 ? (
                <div className="text-sm text-text-muted">
                  <p>Archiving is blocked until you resolve:</p>
                  <ul className="ml-5 list-disc">
                    {campus.activeStudentCount > 0 ? (
                      <li>
                        {campus.activeStudentCount} active or invited student
                        {campus.activeStudentCount === 1 ? "" : "s"}: deactivate or transfer them
                        (student management arrives in Phase 8).
                      </li>
                    ) : null}
                    {campus.activeAdminCount > 0 ? (
                      <li>
                        {campus.activeAdminCount} active campus-admin grant
                        {campus.activeAdminCount === 1 ? "" : "s"}: revoke them on the{" "}
                        <Link href="/hq/admins" className="underline">
                          Admins page
                        </Link>
                        .
                      </li>
                    ) : null}
                  </ul>
                </div>
              ) : (
                <p className="text-sm text-text-muted">
                  No active students or admin grants. Archived campuses become read-only.
                </p>
              )}
              <Disclosure summary="Archive this campus…">
                <p className="mb-2 text-sm text-text-muted">
                  The server re-checks the preconditions. You can restore an archived campus later.
                </p>
                <CampusStatusForm
                  campusId={campus.id}
                  intent="archive"
                  label="Archive campus"
                  variant="danger"
                />
              </Disclosure>
            </div>
          )}
        </div>
      </Card>

      <section aria-labelledby="structure-heading" className="flex flex-col gap-3">
        <h2 id="structure-heading" className="text-xl font-semibold">
          Academic structure
        </h2>
        <CampusTabs
          initial={tab}
          panels={{
            sessions: sessionsPanel,
            batches: batchesPanel,
            sections: sectionsPanel,
            "year-map": yearMapPanel,
          }}
        />
      </section>
    </div>
  );
}
