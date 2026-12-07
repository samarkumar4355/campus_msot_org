import Link from "next/link";

import type { MeetingView } from "@campus-msot/core/community";

import { SafeExternalLink } from "@/components/ui/safe-external-link";

const DATE = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "full",
  timeZone: "Asia/Kolkata",
});

/** Weekly presidents' meetings, newest first. `editBase` adds an edit link (campus managers). */
export function MeetingList({
  meetings,
  editBase,
}: {
  readonly meetings: readonly MeetingView[];
  readonly editBase?: string;
}) {
  if (!meetings.length) return <p>No meetings recorded yet.</p>;
  return (
    <ol className="flex flex-col gap-4">
      {meetings.map((meeting) => (
        <li
          key={meeting.id}
          className="flex flex-col gap-2 rounded-card border border-border-subtle bg-card-bg p-5"
        >
          <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">{meeting.title}</h2>
          <p className="text-sm text-text-muted">
            <time dateTime={meeting.heldOn}>
              {DATE.format(new Date(`${meeting.heldOn}T00:00:00+05:30`))}
            </time>{" "}
            · added by {meeting.createdByName} ({meeting.campusName})
          </p>
          <div>
            <h3 className="font-medium">Agenda</h3>
            <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{meeting.agenda}</p>
          </div>
          {meeting.notes ? (
            <div>
              <h3 className="font-medium">Notes</h3>
              <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{meeting.notes}</p>
            </div>
          ) : null}
          {meeting.meetingUrl ? (
            <p>
              <SafeExternalLink href={meeting.meetingUrl}>Meeting link</SafeExternalLink>
            </p>
          ) : null}
          {editBase ? (
            <p>
              <Link className="underline" href={`${editBase}/${meeting.id}`}>
                Open {meeting.title}
              </Link>
            </p>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
