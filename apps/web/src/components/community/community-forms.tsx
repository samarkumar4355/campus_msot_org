"use client";

import { useActionState } from "react";

import { Input, Textarea } from "@/components/ui/fields";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import {
  createBlogFormAction,
  createMeetingFormAction,
  deleteBlogFormAction,
  deleteMeetingFormAction,
  updateBlogFormAction,
  updateMeetingFormAction,
} from "@/lib/community-actions";
import { fieldError, initialFormState, submittedValue, type FormState } from "@/lib/form-state";

function field(state: FormState, prefix: string, name: string, initial?: string | null) {
  return {
    id: `${prefix}${name}`,
    name,
    error: fieldError(state, name),
    defaultValue: submittedValue(state, name) ?? initial ?? "",
  };
}

export interface BlogFormValues {
  readonly id: string;
  readonly title: string;
  readonly slug: string;
  readonly summary: string | null;
  readonly bodyMd: string;
}

/** Create or edit a blog post. Saving publishes it straight away (no approval step). */
export function BlogForm({ post }: { readonly post?: BlogFormValues }) {
  const [state, formAction] = useActionState(
    post ? updateBlogFormAction : createBlogFormAction,
    initialFormState,
  );
  const prefix = "blog-";
  return (
    <form action={formAction} noValidate className="flex flex-col gap-4">
      <FormStatusMessage
        state={state}
        idPrefix={prefix}
        fieldLabels={{ title: "Title", slug: "Web address", summary: "Summary", bodyMd: "Post" }}
      />
      {post ? <input type="hidden" name="id" value={post.id} /> : null}
      <Input
        label="Title"
        required
        maxLength={200}
        {...field(state, prefix, "title", post?.title)}
      />
      <Input
        label="Web address"
        hint="Lowercase letters, numbers and hyphens, for example tech-club-hackathon-recap. The post appears at /campus-blogs/<web address>."
        required
        maxLength={80}
        {...field(state, prefix, "slug", post?.slug)}
      />
      <Textarea
        label="Summary"
        hint="Optional. One or two sentences shown in the blog list."
        rows={2}
        maxLength={300}
        {...field(state, prefix, "summary", post?.summary)}
      />
      <Textarea
        label="Post"
        hint="Plain text. Leave a blank line between paragraphs."
        required
        rows={14}
        maxLength={20000}
        {...field(state, prefix, "bodyMd", post?.bodyMd)}
      />
      <div>
        <SubmitButton loadingText="Publishing…">
          {post ? "Save changes" : "Publish post"}
        </SubmitButton>
      </div>
    </form>
  );
}

export function DeleteBlogForm({ id }: { readonly id: string }) {
  const [state, formAction] = useActionState(deleteBlogFormAction, initialFormState);
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <FormStatusMessage state={state} />
      <input type="hidden" name="id" value={id} />
      <div>
        <SubmitButton variant="danger" size="sm" loadingText="Deleting…">
          Delete post
        </SubmitButton>
      </div>
    </form>
  );
}

export interface MeetingFormValues {
  readonly id: string;
  readonly heldOn: string;
  readonly title: string;
  readonly agenda: string;
  readonly notes: string | null;
  readonly meetingUrl: string | null;
}

/** Add or edit a weekly presidents' meeting entry. */
export function MeetingForm({ meeting }: { readonly meeting?: MeetingFormValues }) {
  const [state, formAction] = useActionState(
    meeting ? updateMeetingFormAction : createMeetingFormAction,
    initialFormState,
  );
  const prefix = meeting ? `meeting-${meeting.id}-` : "meeting-new-";
  return (
    <form action={formAction} noValidate className="flex flex-col gap-4">
      <FormStatusMessage
        state={state}
        idPrefix={prefix}
        fieldLabels={{
          heldOn: "Date",
          title: "Title",
          agenda: "Agenda",
          notes: "Notes",
          meetingUrl: "Meeting link",
        }}
      />
      {meeting ? <input type="hidden" name="id" value={meeting.id} /> : null}
      <Input
        label="Date"
        type="date"
        required
        {...field(state, prefix, "heldOn", meeting?.heldOn)}
      />
      <Input
        label="Title"
        required
        maxLength={200}
        {...field(state, prefix, "title", meeting?.title)}
      />
      <Textarea
        label="Agenda"
        required
        rows={5}
        maxLength={10000}
        {...field(state, prefix, "agenda", meeting?.agenda)}
      />
      <Textarea
        label="Notes"
        hint="Optional. Decisions and action items after the meeting."
        rows={6}
        maxLength={20000}
        {...field(state, prefix, "notes", meeting?.notes)}
      />
      <Input
        label="Meeting link"
        hint="Optional https:// link, for example the video call."
        type="url"
        {...field(state, prefix, "meetingUrl", meeting?.meetingUrl)}
      />
      <div>
        <SubmitButton loadingText="Saving…">
          {meeting ? "Save meeting" : "Add meeting"}
        </SubmitButton>
      </div>
    </form>
  );
}

export function DeleteMeetingForm({ id }: { readonly id: string }) {
  const [state, formAction] = useActionState(deleteMeetingFormAction, initialFormState);
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <FormStatusMessage state={state} />
      <input type="hidden" name="id" value={id} />
      <div>
        <SubmitButton variant="danger" size="sm" loadingText="Deleting…">
          Delete meeting
        </SubmitButton>
      </div>
    </form>
  );
}
