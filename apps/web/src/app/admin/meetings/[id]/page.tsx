import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { NotFoundError, scopeFor } from "@campus-msot/core/authz";
import { getMeeting, managedCampusId } from "@campus-msot/core/community";

import { DeleteMeetingForm, MeetingForm } from "@/components/community/community-forms";
import { SafeExternalLink } from "@/components/ui/safe-external-link";
import { checkAdminZoneAccess } from "@/lib/zone-guards";

export const metadata = { title: "Meeting · Campus Admin" };

interface Props {
  readonly params: Promise<{ id: string }>;
}
export default async function EditMeetingPage({ params }: Props) {
  const access = await checkAdminZoneAccess();
  if (!access.allowed) return null;
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const scope = await scopeFor(access.data.viewer, "meetings", "read");
  const meeting = await getMeeting(scope, id).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  const back = (
    <Link className="text-accent-text underline" href="/admin/meetings">
      Back to meetings
    </Link>
  );
  if (meeting.campusId !== managedCampusId(scope)) {
    // Another campus's entry: readable by every president, editable only by its campus.
    return (
      <div className="flex min-w-0 flex-col gap-4">
        {back}
        <h1 className="text-2xl font-semibold">{meeting.title}</h1>
        <p className="text-sm text-text-muted">
          {meeting.heldOn} · added by {meeting.createdByName} ({meeting.campusName}). Only that
          campus can edit it.
        </p>
        <h2 className="font-semibold">Agenda</h2>
        <p className="whitespace-pre-line">{meeting.agenda}</p>
        {meeting.notes ? (
          <>
            <h2 className="font-semibold">Notes</h2>
            <p className="whitespace-pre-line">{meeting.notes}</p>
          </>
        ) : null}
        {meeting.meetingUrl ? (
          <p>
            <SafeExternalLink href={meeting.meetingUrl}>Meeting link</SafeExternalLink>
          </p>
        ) : null}
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-6">
      {back}
      <h1 className="text-2xl font-semibold">Edit meeting</h1>
      <MeetingForm meeting={meeting} />
      <section className="rounded-card border border-danger-border p-4">
        <h2 className="mb-2 font-semibold">Delete</h2>
        <p className="mb-3 text-sm">Only the campus that added a meeting can delete it.</p>
        <DeleteMeetingForm id={meeting.id} />
      </section>
    </div>
  );
}
