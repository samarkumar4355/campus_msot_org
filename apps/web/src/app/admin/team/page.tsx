import Link from "next/link";

import { isFreshAuth } from "@campus-msot/core/auth";
import { can, ForbiddenError } from "@campus-msot/core/authz";
import { managedCampusId, searchHandoverCandidates } from "@campus-msot/core/community";
import { listCampusTeam } from "@campus-msot/core/dal";

import { TeamView } from "@/components/admin/operational-views";
import { HandOverForm, RemoveAccessForm } from "@/components/admin/team-forms";
import { buttonClasses } from "@/components/ui/button";
import { PermissionDenied } from "@/components/ui/feedback";
import { Notice } from "@/components/ui/notice";
import { operationalScope } from "@/lib/operational-pages";
import { checkAdminZoneAccess } from "@/lib/zone-guards";

export const metadata = { title: "Team · Campus Admin" };

const SAVED: Record<string, string> = {
  handover: "Access given. The new president can sign in to the campus admin area now.",
  removed: "Access removed.",
};

interface Props {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}
export default async function TeamPage({ searchParams }: Props) {
  const access = await checkAdminZoneAccess();
  if (!access.allowed) return null;
  const { viewer } = access.data;
  const params = await searchParams;
  const requested = typeof params.campusId === "string" ? params.campusId : undefined;
  const scope = await operationalScope(viewer, "admin_team", "route.admin.team", requested).catch(
    (error: unknown) => {
      if (error instanceof ForbiddenError) return null;
      throw error;
    },
  );
  if (!scope) return <PermissionDenied whoCanSee="Campus Admins assigned to this campus." />;
  const rows = await listCampusTeam(scope, requested);

  const campusId = managedCampusId(scope);
  const manages =
    viewer.authenticated &&
    campusId !== null &&
    can(viewer, "admin_team:handover", { campusId }).allowed;
  if (!manages || !viewer.authenticated) return <TeamView rows={rows} />;

  const q = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const candidates = q.length >= 2 ? await searchHandoverCandidates(scope, q) : [];
  const saved = typeof params.saved === "string" ? SAVED[params.saved] : undefined;
  const fresh = isFreshAuth(viewer.session, 15);

  return (
    <TeamView
      rows={rows}
      viewerUserId={viewer.userId}
      renderRemove={(row) => <RemoveAccessForm grantId={row.id} personName={row.name} />}
    >
      {saved ? <Notice>{saved}</Notice> : null}
      {!fresh ? (
        <Notice tone="info">
          Team changes need a sign-in within the last 15 minutes. You will be asked to{" "}
          <Link href="/reauth?next=%2Fadmin%2Fteam" className="underline">
            confirm your identity
          </Link>{" "}
          when you save.
        </Notice>
      ) : null}
      <section aria-labelledby="handover-heading" className="flex flex-col gap-3">
        <h2 id="handover-heading" className="text-lg font-semibold">
          Hand over to the next president
        </h2>
        <p className="text-sm text-text-muted">
          Find a student of this campus. They get the campus manager account as President. You keep
          your access until you remove it.
        </p>
        <form method="get" action="/admin/team" className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-sm">
            Name, roll number or email
            <input
              className="rounded border p-2"
              name="q"
              defaultValue={q}
              minLength={2}
              maxLength={100}
            />
          </label>
          <button type="submit" className={buttonClasses("secondary", "sm")}>
            Search
          </button>
        </form>
        {q.length >= 2 ? (
          candidates.length ? (
            <ul className="flex flex-col divide-y divide-border-subtle rounded-card border border-border-subtle">
              {candidates.map((c) => (
                <li
                  key={c.studentId}
                  className="flex flex-wrap items-center justify-between gap-3 p-3"
                >
                  <div>
                    <p className="font-medium">{c.fullName}</p>
                    <p className="text-sm text-text-muted">
                      {c.rollNo} · {c.officialEmail}
                    </p>
                    {!c.hasAccount ? (
                      <p className="text-sm text-text-muted">
                        No activated account yet. They need to sign in once first.
                      </p>
                    ) : c.existingGrantCampus ? (
                      <p className="text-sm text-text-muted">
                        Already has access ({c.existingGrantCampus}).
                      </p>
                    ) : null}
                  </div>
                  {c.hasAccount && !c.existingGrantCampus ? (
                    <HandOverForm studentId={c.studentId} studentName={c.fullName} />
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p>No active students of this campus match “{q}”.</p>
          )
        ) : null}
      </section>
    </TeamView>
  );
}
