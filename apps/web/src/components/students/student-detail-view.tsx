import Link from "next/link";

import type { BatchWithSectionsOption } from "@/lib/students-list";
import type { Audience } from "@campus-msot/core/authz";
import type {
  HandleConflictView,
  StudentActivityItem,
  StudentDetailView,
  StudentHandleView,
  TransferTargetCampusOption,
} from "@campus-msot/core/dal";
import type { ReactNode } from "react";

import {
  DeactivateStudentForm,
  EditStudentForm,
  ReactivateStudentForm,
  ResendActivationForm,
  TransferStudentForm,
} from "@/components/students/student-detail-forms";
import {
  StudentDetailTabs,
  type StudentDetailTab,
} from "@/components/students/student-detail-tabs";
import { StudentHandlesPanel } from "@/components/students/student-handles-panel";
import { EmptyState } from "@/components/ui/feedback";
import { Notice } from "@/components/ui/notice";
import { SafeExternalLink } from "@/components/ui/safe-external-link";
import { StatusChip, type StatusTone } from "@/components/ui/status-chip";
import { formatAbsolute } from "@/lib/format-time";

const STATUS_META: Readonly<
  Record<StudentDetailView["student"]["status"], { label: string; tone: StatusTone }>
> = {
  active: { label: "Active", tone: "success" },
  invited: { label: "Invited", tone: "info" },
  inactive: { label: "Deactivated", tone: "warning" },
  graduated: { label: "Graduated", tone: "neutral" },
  transferred: { label: "Transferred", tone: "neutral" },
};

const SAVED_MESSAGES: Readonly<Record<string, string>> = {
  pr_disqualified: "PR disqualified. The student can see the reason.",
  created: "Student added in invited status.",
  updated: "Student roster updated.",
  deactivated: "Student deactivated.",
  deactivated_grant_pending:
    "Student deactivated. Their sessions are ended; Mirai HQ must revoke their Campus Admin grant.",
  reactivated: "Student reactivated.",
  activation_sent: "Activation link sent to the student's official email.",
  transferred: "Student transferred to the target campus.",
  handle_updated: "Platform handle updated.",
  handle_unchanged: "That handle is already saved; nothing changed.",
  conflict_resolved: "Handle conflict marked as resolved.",
  codeforces_resync: "Codeforces sync requested. Refresh shortly for updated stats.",
};

export function StudentDetailViewShell({
  mode,
  audience,
  detail,
  activity,
  batches,
  transferTargets,
  handles,
  handleConflicts,
  isSelf,
  initialTab,
  savedKey,
  codingPanel,
  readinessPanel,
  academicPanel,
  openSourcePanel,
  workPanels,
}: {
  readonly mode: "admin" | "hq";
  readonly audience: Audience;
  readonly detail: StudentDetailView;
  readonly activity: readonly StudentActivityItem[];
  readonly batches: readonly BatchWithSectionsOption[];
  readonly transferTargets: readonly TransferTargetCampusOption[];
  readonly handles: readonly StudentHandleView[];
  readonly handleConflicts: readonly HandleConflictView[];
  readonly isSelf: boolean;
  readonly initialTab: StudentDetailTab;
  readonly savedKey?: string;
  readonly codingPanel?: ReactNode;
  readonly readinessPanel?: ReactNode;
  readonly academicPanel?: ReactNode;
  readonly openSourcePanel?: ReactNode;
  readonly workPanels?: { work: ReactNode; achievements: ReactNode; certificates: ReactNode };
}) {
  const statusMeta = STATUS_META[detail.student.status];
  const canEditPhone = audience === "campus_admin_staff" || audience === "super_admin";
  const backHref = mode === "hq" ? "/hq/students" : "/admin/students";
  const savedMessage = savedKey ? SAVED_MESSAGES[savedKey] : undefined;

  const profilePanel = (
    <div className="flex flex-col gap-6">
      <section className="rounded-card border border-border-subtle bg-card-bg p-5">
        <h2 className="mb-3 text-lg font-semibold">Roster &amp; Profile Summary</h2>
        <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-text-muted">Roll number</dt>
            <dd className="font-mono font-medium">{detail.student.rollNo}</dd>
          </div>
          <div>
            <dt className="text-text-muted">Official email</dt>
            <dd>{detail.student.officialEmail}</dd>
          </div>
          <div>
            <dt className="text-text-muted">Campus</dt>
            <dd>{detail.campusLabel}</dd>
          </div>
          <div>
            <dt className="text-text-muted">Batch &amp; Year</dt>
            <dd>
              {detail.batchLabel ?? "—"}
              {detail.yearOfStudy !== null ? ` · Year ${detail.yearOfStudy}` : ""}
            </dd>
          </div>
          <div>
            <dt className="text-text-muted">Section</dt>
            <dd>{detail.sectionCode ? `Section ${detail.sectionCode}` : "—"}</dd>
          </div>
          <div>
            <dt className="text-text-muted">Profile completion</dt>
            <dd className="tabular-nums">{detail.profileCompletion}%</dd>
          </div>
          {canEditPhone ? (
            <div>
              <dt className="text-text-muted">Phone</dt>
              <dd>{detail.student.phone ?? "—"}</dd>
            </div>
          ) : null}
          <div>
            <dt className="text-text-muted">Track</dt>
            <dd>{detail.profile.track ?? "—"}</dd>
          </div>
          {detail.student.activatedAt ? (
            <div>
              <dt className="text-text-muted">Activated</dt>
              <dd>{formatAbsolute(detail.student.activatedAt)}</dd>
            </div>
          ) : null}
          {detail.student.deactivatedAt ? (
            <div>
              <dt className="text-text-muted">Deactivated</dt>
              <dd>{formatAbsolute(detail.student.deactivatedAt)}</dd>
            </div>
          ) : null}
          {canEditPhone && detail.student.deactivationReason ? (
            <div className="sm:col-span-2">
              <dt className="text-text-muted">Deactivation reason</dt>
              <dd>{detail.student.deactivationReason}</dd>
            </div>
          ) : null}
        </dl>

        {detail.profile.githubUrl ||
        detail.profile.linkedinUrl ||
        detail.profile.resumeUrl ||
        detail.profile.portfolioUrl ||
        detail.leetcodeHandle ? (
          <div className="mt-4 border-t border-border-subtle pt-4">
            <h3 className="mb-2 text-sm font-semibold text-text-muted">Profile links</h3>
            <ul className="flex flex-wrap gap-4 text-sm">
              {detail.profile.githubUrl ? (
                <li>
                  <SafeExternalLink href={detail.profile.githubUrl}>GitHub</SafeExternalLink>
                </li>
              ) : null}
              {detail.profile.linkedinUrl ? (
                <li>
                  <SafeExternalLink href={detail.profile.linkedinUrl}>LinkedIn</SafeExternalLink>
                </li>
              ) : null}
              {detail.profile.resumeUrl ? (
                <li>
                  <SafeExternalLink href={detail.profile.resumeUrl}>Resume</SafeExternalLink>
                </li>
              ) : null}
              {detail.profile.portfolioUrl ? (
                <li>
                  <SafeExternalLink href={detail.profile.portfolioUrl}>Portfolio</SafeExternalLink>
                </li>
              ) : null}
              {detail.leetcodeHandle ? (
                <li className="text-text-muted">LeetCode: {detail.leetcodeHandle}</li>
              ) : null}
            </ul>
          </div>
        ) : null}
      </section>

      <StudentHandlesPanel
        mode={mode}
        studentId={detail.student.id}
        handles={handles}
        conflicts={handleConflicts}
      />

      {/* HQ is view-only for student records: only the campus manager edits them. */}
      {mode === "admin" ? (
        <>
          <section className="rounded-card border border-border-subtle bg-card-bg p-5">
            <h2 className="mb-3 text-lg font-semibold">Edit Roster Fields</h2>
            <EditStudentForm
              mode={mode}
              detail={detail}
              batches={batches}
              canEditPhone={canEditPhone}
            />
          </section>

          {detail.student.status === "invited" ? (
            <section className="rounded-card border border-border-subtle bg-card-bg p-5">
              <h2 className="mb-2 text-lg font-semibold">Activation</h2>
              <p className="mb-3 text-sm text-text-muted">
                This student has not activated their account yet. Send a fresh 30-minute activation
                link to {detail.student.officialEmail}.
              </p>
              <ResendActivationForm mode={mode} studentId={detail.student.id} />
            </section>
          ) : null}

          {detail.student.status === "invited" || detail.student.status === "active" ? (
            <section className="rounded-card border border-border-subtle bg-card-bg p-5">
              <h2 className="mb-3 text-lg font-semibold">Deactivate Student</h2>
              <DeactivateStudentForm
                mode={mode}
                studentId={detail.student.id}
                activeGrantTitle={detail.activeAdminGrant?.title ?? null}
                isSelf={isSelf}
              />
            </section>
          ) : null}

          {detail.student.status === "inactive" ? (
            <section className="rounded-card border border-border-subtle bg-card-bg p-5">
              <h2 className="mb-3 text-lg font-semibold">Reactivate Student</h2>
              <ReactivateStudentForm mode={mode} studentId={detail.student.id} />
            </section>
          ) : null}
        </>
      ) : null}

      {mode === "hq" &&
      (detail.student.status === "invited" || detail.student.status === "active") ? (
        <section className="rounded-card border border-border-subtle bg-card-bg p-5">
          <h2 className="mb-2 text-lg font-semibold">Transfer Campus (HQ only)</h2>
          <p className="mb-3 text-sm text-text-muted">
            Ends the active enrolment and starts a new active enrolment in the target campus and
            batch. Existing platform handles and snapshots remain intact.
          </p>
          <TransferStudentForm
            studentId={detail.student.id}
            currentRollNo={detail.student.rollNo}
            targets={transferTargets}
            activeGrantTitle={detail.activeAdminGrant?.title ?? null}
          />
        </section>
      ) : null}

      <section className="rounded-card border border-border-subtle bg-card-bg p-5">
        <h2 className="mb-3 text-lg font-semibold">Enrolment History</h2>
        {detail.enrolments.length === 0 ? (
          <p className="text-sm text-text-muted">No enrolment records yet.</p>
        ) : (
          <ul className="divide-y divide-border-subtle text-sm">
            {detail.enrolments.map((enr) => (
              <li key={enr.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div>
                  <span className="font-medium">
                    {enr.campusLabel} · {enr.batchLabel}
                  </span>
                  {enr.sectionCode ? ` · Section ${enr.sectionCode}` : ""}
                  <span className="ml-2 text-text-muted">({enr.reason})</span>
                </div>
                <div className="flex items-center gap-2 text-text-muted">
                  <span>
                    {enr.startsOn}
                    {enr.endsOn ? ` → ${enr.endsOn}` : " → present"}
                  </span>
                  {enr.isActive ? (
                    <StatusChip tone="success" size="sm">
                      Active
                    </StatusChip>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );

  const activityPanel = (
    <section className="rounded-card border border-border-subtle bg-card-bg p-5">
      <h2 className="mb-3 text-lg font-semibold">Activity</h2>
      {activity.length === 0 ? (
        <EmptyState
          title="No audit activity recorded yet"
          description="Changes to this student's roster, status, or campus transfers appear here."
          action={null}
        />
      ) : (
        <ul className="divide-y divide-border-subtle text-sm" data-testid="student-activity-list">
          {activity.map((item) => (
            <li key={item.id} className="flex flex-col gap-1 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono font-medium">{item.action}</span>
                <span className="text-text-muted">{formatAbsolute(item.at)}</span>
              </div>
              <p className="text-text-muted">
                Actor: {item.actorName ?? "System"}
                {item.actorRoles.length > 0 ? ` (${item.actorRoles.join(", ")})` : ""}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <p className="text-sm text-text-muted">
            <Link href={backHref} className="underline">
              Students
            </Link>{" "}
            / {detail.student.rollNo}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold">{detail.student.fullName}</h1>
            <StatusChip tone={statusMeta.tone}>{statusMeta.label}</StatusChip>
            {detail.activeAdminGrant ? (
              <StatusChip tone="info" size="sm">
                Admin: {detail.activeAdminGrant.title}
              </StatusChip>
            ) : null}
          </div>
          <p className="text-sm text-text-muted">
            {detail.campusLabel} · {detail.batchLabel ?? "No active batch"}
            {detail.sectionCode ? ` · Section ${detail.sectionCode}` : ""}
          </p>
        </div>
      </div>

      {savedMessage ? <Notice tone="success">{savedMessage}</Notice> : null}

      {detail.student.status === "inactive" && detail.activeAdminGrant ? (
        <Notice tone="warning">
          <p className="font-semibold">Active Campus Admin grant requires revocation</p>
          {mode === "hq" ? (
            <p>
              This student is deactivated but still holds an active Campus Admin grant. Revoke it in{" "}
              <Link href="/hq/admins" className="underline">
                Campus admins
              </Link>
              .
            </p>
          ) : (
            <p>
              This student is deactivated and their sessions are suspended. Mirai HQ has been
              flagged to revoke their Campus Admin grant.
            </p>
          )}
        </Notice>
      ) : null}

      <StudentDetailTabs
        initial={initialTab}
        profilePanel={profilePanel}
        codingPanel={codingPanel}
        readinessPanel={readinessPanel}
        academicPanel={academicPanel}
        activityPanel={activityPanel}
        openSourcePanel={openSourcePanel}
        workPanels={workPanels}
      />
    </div>
  );
}
