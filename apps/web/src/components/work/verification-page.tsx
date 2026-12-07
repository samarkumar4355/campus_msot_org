import Link from "next/link";
import { notFound } from "next/navigation";

import { can, scopeFor, NotFoundError } from "@campus-msot/core/authz";
import { listHqCampusOptions } from "@campus-msot/core/dal";
import { getSetting } from "@campus-msot/core/settings";
import {
  listVerification,
  getVerificationDetail,
  getQueueItemKinds,
  getQueueItemKind,
  VERIFICATION_LIST,
  verificationOptions,
} from "@campus-msot/core/verification";

import { ReviewForm } from "./review-form";

import { ExportMenu } from "@/components/exports/export-menu";
import { Button } from "@/components/ui/button";
import { PermissionDenied } from "@/components/ui/feedback";
import { Input, Select } from "@/components/ui/fields";
import { SafeExternalLink } from "@/components/ui/safe-external-link";
import { readHqCampusFilter } from "@/lib/hq-campus-filter";
import { checkAdminZoneAccess, checkHqZoneAccess } from "@/lib/zone-guards";

export type VerificationSearch = Record<string, string | string[] | undefined>;
export async function VerificationPage({
  zone,
  searchParams,
}: {
  zone: "admin" | "hq";
  searchParams: Promise<VerificationSearch>;
}) {
  const access = await (zone === "admin" ? checkAdminZoneAccess() : checkHqZoneAccess());
  if (!access.allowed) return <PermissionDenied whoCanSee={access.whoCanSee} />;
  const search = { ...(await searchParams) };
  if (zone === "hq" && search.campusId === undefined) {
    const selected = await readHqCampusFilter(await listHqCampusOptions(access.data.scope));
    if (selected) search.campusId = selected.id;
  }
  const parsed = VERIFICATION_LIST.parseStrict(
    Object.fromEntries(
      Object.entries(search).filter(
        ([key, value]) => !["item", "itemKind", "saved"].includes(key) && value !== "",
      ),
    ),
  );
  if (!parsed.success) notFound();
  const query = parsed.data;
  const scope = await scopeFor(access.data.viewer, "work_items", "read");
  const data = await (async () => {
    try {
      const rows = await listVerification(scope, query.filters);
      const options = await verificationOptions(scope, query.filters.campusId);
      const detail =
        search.item === undefined
          ? null
          : typeof search.item === "string" && typeof search.itemKind === "string"
            ? await getVerificationDetail(scope, search.itemKind, search.item)
            : notFound();
      return { rows: query.sort.dir === "desc" ? rows.reverse() : rows, options, detail };
    } catch (error) {
      if (error instanceof NotFoundError) notFound();
      throw error;
    }
  })();
  const params = VERIFICATION_LIST.toSearchParams(query);
  const base = `/${zone}/verification`;
  const itemHref = (id: string, kind: string) => {
    const next = new URLSearchParams(params);
    next.set("item", id);
    next.set("itemKind", kind);
    return `${base}?${next}`;
  };
  const pageHref = (page: number) =>
    `${base}?${VERIFICATION_LIST.toSearchParams({ ...query, page })}`;
  const { detail } = data;
  const adapter = detail ? getQueueItemKind(detail.item.kind) : null;
  const canReview =
    detail &&
    can(access.data.viewer, "work_items:verify", {
      studentId: detail.item.studentId,
      campusId: detail.item.campusId,
    }).allowed &&
    ["pending", "correction_pending"].includes(detail.item.status);
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Verification queue</h1>
        <p className="text-text-muted">{data.rows.length} items · Oldest submissions first</p>
      </header>
      <form action={base} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {query.filters.campusId ? (
          <input type="hidden" name="campusId" value={query.filters.campusId} />
        ) : null}
        <Select
          name="kind"
          label="Kind"
          defaultValue={query.filters.kind ?? ""}
          placeholder="All kinds"
          options={getQueueItemKinds().map((kind) => ({ value: kind.key, label: kind.label }))}
        />
        <Select
          name="batch"
          label="Batch"
          defaultValue={query.filters.batch ?? ""}
          placeholder="All batches"
          options={data.options.batches.map((row) => ({ value: row.id, label: row.label }))}
        />
        <Select
          name="section"
          label="Section"
          defaultValue={query.filters.section ?? ""}
          placeholder="All sections"
          options={data.options.sections
            .filter((row) => !query.filters.batch || row.batchId === query.filters.batch)
            .map((row) => ({ value: row.id, label: row.label }))}
        />
        <Select
          name="student"
          label="Student"
          defaultValue={query.filters.student ?? ""}
          placeholder="All students"
          options={data.options.students.map((row) => ({
            value: row.id,
            label: `${row.label} (${row.rollNo})`,
          }))}
        />
        <Select
          name="status"
          label="Status"
          defaultValue={query.filters.status ?? "pending"}
          options={[
            ["pending", "In review"],
            ["correction_pending", "Corrections"],
            ["verified", "Verified"],
            ["rejected", "Needs fixing"],
            ["draft", "Drafts"],
            ["all", "All statuses"],
          ].map(([value, label]) => ({ value: value!, label: label! }))}
        />
        <Input
          name="olderThan"
          label="Older than days"
          type="number"
          min={0}
          max={36500}
          defaultValue={query.filters.olderThan}
        />
        <div className="flex items-center gap-4">
          <Button type="submit">Apply filters</Button>
          <Link href={base}>Clear</Link>
          <ExportMenu
            csvHref={`/api/v1/exports/verification.csv?${params}`}
            csvLabel="Export CSV"
          />
        </div>
      </form>
      {search.saved === "1" ? (
        <p role="status">Decision saved. The student has been notified.</p>
      ) : null}
      <ul className="space-y-2">
        {data.rows
          .slice((query.page - 1) * query.pageSize, query.page * query.pageSize)
          .map((row) => (
            <li key={row.id} className="rounded-card border border-border p-4">
              <Link className="font-medium underline" href={itemHref(row.id, row.kind)}>
                {row.title}
              </Link>
              <p className="text-sm">
                {row.studentName} · {row.campusName} · {row.kind} · {row.status}
              </p>
              <p className="text-sm text-text-muted">
                {row.submittedAt?.toISOString() ?? "Not submitted"}
              </p>
            </li>
          ))}
      </ul>
      {!data.rows.length ? (
        <p>No items match these filters. New submissions will appear here.</p>
      ) : null}
      <nav aria-label="Queue pagination" className="flex gap-4">
        {query.page > 1 ? <Link href={pageHref(query.page - 1)}>Previous</Link> : null}
        {query.page * query.pageSize < data.rows.length ? (
          <Link href={pageHref(query.page + 1)}>Next</Link>
        ) : null}
      </nav>
      {detail && adapter ? (
        <section
          aria-label="Review panel"
          className="space-y-5 rounded-card border border-border p-4 sm:p-6"
        >
          <h2 className="text-xl font-semibold">Review: {detail.item.title}</h2>
          <p>
            {detail.item.studentName} · Version {detail.item.version} · {detail.item.status}
          </p>
          <dl className="grid gap-3 sm:grid-cols-2">
            {adapter.render(detail).map((field) => (
              <div key={field.label} className="min-w-0">
                <dt className="font-medium">{field.label}</dt>
                <dd className="break-words whitespace-pre-wrap">
                  {field.href ? (
                    <SafeExternalLink href={field.href}>{field.text}</SafeExternalLink>
                  ) : (
                    field.text
                  )}
                </dd>
              </div>
            ))}
          </dl>
          {canReview ? (
            <ReviewForm
              key={`${detail.item.id}:${detail.item.version}`}
              id={detail.item.id}
              version={detail.item.version}
              kind={detail.item.kind}
              zone={zone}
              controls={adapter.reviewControls(detail)}
              rubric={await getSetting(undefined, "review.mentorRubric")}
            />
          ) : (
            <p>
              {detail.item.studentId === access.data.viewer.student?.id
                ? "You cannot review your own submission."
                : "This version is not awaiting review."}
            </p>
          )}
          <h3 className="font-semibold">Previous decisions</h3>
          {detail.reviews.length ? (
            <ul className="space-y-3">
              {detail.reviews.map((review, index) => (
                <li key={index}>
                  <p>
                    {review.decision} · Version {review.version} · {review.reviewer} ·{" "}
                    {review.decidedAt?.toISOString()}
                  </p>
                  {review.reason ? <p>{review.reason}</p> : null}
                  {review.privateNote ? <p>Private note: {review.privateNote}</p> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p>No previous decisions.</p>
          )}
          <h3 className="font-semibold">Other submissions</h3>
          {detail.otherItems.length ? (
            <ul>
              {detail.otherItems.map((item) => (
                <li key={item.id}>
                  <Link className="underline" href={itemHref(item.id, item.kind)}>
                    {item.title}
                  </Link>{" "}
                  · {item.status}
                </li>
              ))}
            </ul>
          ) : (
            <p>No other submissions.</p>
          )}
        </section>
      ) : null}
    </div>
  );
}
