import { activeOssPolicy } from "@campus-msot/core/oss";

import type { Metadata } from "next";

import { Button } from "@/components/ui/button";
import { activateOssPolicyForm } from "@/lib/oss-actions";
import { checkHqZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = { title: "OSS policy", robots: { index: false, follow: false } };
export default async function Page({
  searchParams,
}: {
  readonly searchParams: Promise<{ saved?: string }>;
}) {
  const access = await checkHqZoneAccess();
  if (!access.allowed) return null;
  const policy = await activeOssPolicy();
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <h1 className="text-2xl font-semibold">Open Source policy</h1>
      <p className="text-sm text-text-muted">
        Active version: {policy.id}. Changes create a new version and queue reclassification for all
        linked accounts.
      </p>
      {(await searchParams).saved === "1" ? (
        <p role="status">Policy activated. Reclassification queued.</p>
      ) : null}
      <form
        action={activateOssPolicyForm}
        className="flex flex-col gap-5 rounded-card border border-border-subtle bg-card-bg p-5"
      >
        <label>
          Internal owner denylist
          <textarea
            className="mt-2 block min-h-32 w-full rounded-control border border-border-strong bg-surface p-3"
            name="denylist"
            defaultValue={policy.rules.internalOwnerDenylist.join("\n")}
            maxLength={101000}
          />
          <span className="text-sm text-text-muted">
            GitHub owner logins, separated by commas or new lines. Matching ignores case.
          </span>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            name="excludeOtherStudents"
            defaultChecked={policy.rules.excludeOtherStudents}
          />
          Exclude repositories owned by other MSOT students
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            name="enrolmentWindow"
            defaultChecked={policy.rules.enrolmentWindow}
          />
          Only count PRs created after enrolment
        </label>
        <Button type="submit">Activate new policy version</Button>
      </form>
    </div>
  );
}
