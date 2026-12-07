import Link from "next/link";
import { notFound } from "next/navigation";

import { NotFoundError } from "@campus-msot/core/authz";

import type { Metadata } from "next";

import { PermissionDenied } from "@/components/ui/feedback";
import { Notice } from "@/components/ui/notice";
import { SafeExternalLink } from "@/components/ui/safe-external-link";
import { WorkControls } from "@/components/work/work-controls";
import { WorkForm } from "@/components/work/work-form";
import { WORK_FIELDS, WORK_KINDS, WORK_STATUSES, workFormValues } from "@/lib/work-fields";
import { loadOwnWork, loadOwnWorkItem } from "@/lib/work-page";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = {
  title: "Work submission",
  robots: { index: false, follow: false },
};
interface WorkDetailProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ correct?: string; saved?: string }>;
}
export default async function WorkDetailPage({ params, searchParams }: WorkDetailProps) {
  const { id } = await params;
  const access = await checkMemberZoneAccess(`/app/me/work/${id}`);
  if (!access.allowed) return <PermissionDenied whoCanSee={access.whoCanSee} />;
  const data = await loadOwnWorkItem(access.data.viewer, id).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  const { item, content, reviews } = data;
  const query = await searchParams;
  const ownWork = await loadOwnWork(access.data.viewer);
  // No approval step: every item except an old in-review correction is edited in place.
  const editable = item.status !== "correction_pending";
  const values = workFormValues(content);
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Link className="text-accent-text underline" href="/app/me/work">
        Back to My Work
      </Link>
      <header>
        <p className="text-sm text-text-muted">
          {WORK_KINDS[item.kind]} · Version {item.version}
        </p>
        <h1 className="text-2xl font-semibold [overflow-wrap:anywhere]">{item.title}</h1>
        <p data-testid="work-status" className="font-medium">
          {WORK_STATUSES[item.status]}
        </p>
        <p className="text-sm text-text-muted">
          Updated{" "}
          <time dateTime={item.updatedAt.toISOString()}>
            {item.updatedAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
          </time>
        </p>
      </header>
      {query.saved === "1" ? <Notice>Saved.</Notice> : null}
      {item.kind === "project" ? (
        <Link
          className="self-start text-accent-text underline"
          href={`/app/products/new?fromProject=${item.id}`}
        >
          Publish as a product
        </Link>
      ) : null}
      {reviews.length ? (
        <section aria-label="Review history" className="flex flex-col gap-3">
          <h2 className="text-xl font-semibold">Review history</h2>
          {[...reviews].reverse().map((review, index) => (
            <div key={index} className="rounded-card border border-border-subtle p-4">
              <p className="font-medium">
                {review.decision === "verified" ? "Verified" : "Needs fixing"}
              </p>
              {review.reason ? (
                <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{review.reason}</p>
              ) : null}
              {review.rating != null ? <p>Mentor rating: {review.rating}/5</p> : null}
            </div>
          ))}
        </section>
      ) : null}
      <section
        aria-label="Submitted details"
        className="rounded-card border border-border-subtle bg-card-bg p-5"
      >
        <h2 className="mb-4 text-xl font-semibold">Submitted details</h2>
        <dl className="grid min-w-0 gap-4 sm:grid-cols-2">
          {WORK_FIELDS[item.kind].map((field) => {
            const value = values[field.name];
            if (!value) return null;
            return (
              <div key={field.name} className="min-w-0">
                <dt className="text-sm text-text-muted">{field.label}</dt>
                <dd className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {field.type === "url" ? (
                    <SafeExternalLink href={value}>{field.label}</SafeExternalLink>
                  ) : field.type === "project" ? (
                    (ownWork.find((row) => row.id === value)?.title ?? "Project unavailable")
                  ) : field.type === "checkbox" ? (
                    value === "true" ? (
                      "Yes"
                    ) : (
                      "No"
                    )
                  ) : (
                    value
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
      </section>
      {editable ? (
        <section className="flex min-w-0 flex-col gap-3">
          <h2 className="text-xl font-semibold">
            {item.status === "draft" ? "Edit draft" : "Edit"}
          </h2>
          <WorkForm
            key={item.version}
            kind={item.kind}
            mode={item.status === "draft" ? "draft" : "edit"}
            id={item.id}
            version={item.version}
            values={values}
            projects={ownWork.filter((row) => row.kind === "project")}
          />
        </section>
      ) : null}
      <WorkControls key={item.version} id={item.id} version={item.version} status={item.status} />
    </div>
  );
}
