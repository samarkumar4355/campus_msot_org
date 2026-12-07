import { scopeFor } from "@campus-msot/core/authz";
import { listMeetings } from "@campus-msot/core/community";

import { MeetingForm } from "@/components/community/community-forms";
import { MeetingList } from "@/components/community/meeting-list";
import { Notice } from "@/components/ui/notice";
import { checkAdminZoneAccess } from "@/lib/zone-guards";

export const metadata = { title: "Presidents' meeting · Campus Admin" };

const SAVED: Readonly<Record<string, string>> = {
  created: "Meeting added.",
  updated: "Meeting saved.",
  deleted: "Meeting deleted.",
};

interface Props {
  readonly searchParams: Promise<{ saved?: string }>;
}
export default async function AdminMeetingsPage({ searchParams }: Props) {
  const access = await checkAdminZoneAccess();
  if (!access.allowed) return null;
  const meetings = await listMeetings(await scopeFor(access.data.viewer, "meetings", "read"));
  const saved = SAVED[(await searchParams).saved ?? ""];
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header>
        <h1 className="text-2xl font-semibold">Weekly presidents&apos; meeting</h1>
        <p className="text-text-muted">
          Agenda and notes shared by every campus president. HQ can read them.
        </p>
      </header>
      {saved ? <Notice>{saved}</Notice> : null}
      <section className="rounded-card border border-border-subtle bg-card-bg p-5">
        <h2 className="mb-4 text-lg font-semibold">Add a meeting</h2>
        <MeetingForm />
      </section>
      <section aria-label="Meetings" className="flex flex-col gap-3">
        <MeetingList meetings={meetings} editBase="/admin/meetings" />
      </section>
    </div>
  );
}
