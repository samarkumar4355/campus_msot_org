import { scopeFor } from "@campus-msot/core/authz";
import { listMeetings } from "@campus-msot/core/community";

import { MeetingList } from "@/components/community/meeting-list";
import { checkHqZoneAccess } from "@/lib/zone-guards";

export const metadata = { title: "Presidents' meeting · HQ" };

/** HQ reads the weekly presidents' meeting; campus presidents write it. */
export default async function HqMeetingsPage() {
  const access = await checkHqZoneAccess();
  if (!access.allowed) return null;
  const meetings = await listMeetings(await scopeFor(access.data.viewer, "meetings", "read"));
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header>
        <h1 className="text-2xl font-semibold">Weekly presidents&apos; meeting</h1>
        <p className="text-text-muted">View only. Campus presidents add the agenda and notes.</p>
      </header>
      <MeetingList meetings={meetings} />
    </div>
  );
}
