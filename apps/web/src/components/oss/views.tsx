import Link from "next/link";

import { OssActivityChart, type ActivityMonth } from "./activity-chart";

import type { getOssDetail, OssLeaderboardRow, StoredPrView } from "@campus-msot/core/oss";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { DataStateBadge } from "@/components/ui/data-state-badge";
import { SafeExternalLink } from "@/components/ui/safe-external-link";
import { StatusChip } from "@/components/ui/status-chip";
import { formatAbsolute } from "@/lib/format-time";
import { disqualifyPrForm, resyncGithubForm } from "@/lib/oss-actions";

export type OssDetail = Awaited<ReturnType<typeof getOssDetail>>;
const card = "min-w-0 rounded-card border border-border-subtle bg-card-bg p-5";
const showDate = (value: Date | null | undefined): string =>
  value ? formatAbsolute(value) : "Not available";
export const OSS_LIMITATIONS =
  "Counts include public repositories only. Private contributions are not visible to us.";
export function OssSummary({
  data,
  own = false,
}: {
  readonly data: OssDetail;
  readonly own?: boolean;
}) {
  const m = data.metrics;
  return (
    <section className={card} aria-label="Open Source summary">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">
            {own ? "Your Open Source activity" : "Open Source activity"}
          </h2>
          <p className="text-sm text-text-muted">
            {data.account?.handle ?? "No GitHub account linked"} ·{" "}
            {data.account?.ownershipVerifiedAt ? "Ownership verified" : "Ownership unverified"}
          </p>
        </div>
        <DataStateBadge
          state={data.sync?.status ?? (data.account ? "pending_first_sync" : "not_linked")}
          at={data.sync?.lastSuccessAt}
        />
      </div>
      <dl className="my-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
        {(
          [
            ["Total", m?.totalQualifying],
            ["Open", m?.open],
            ["Merged", m?.merged],
            ["Closed (not merged)", m?.closedUnmerged],
            ["Repositories", m?.reposCount],
            ["Organisations", m?.orgsCount],
          ] as const
        ).map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-text-muted">{label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums">{value ?? "—"}</dd>
          </div>
        ))}
      </dl>
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-text-muted">Last PR</dt>
          <dd>{showDate(m?.lastPrAt)}</dd>
        </div>
        <div>
          <dt className="text-text-muted">Last synced</dt>
          <dd>{showDate(data.sync?.lastSuccessAt)}</dd>
        </div>
        <div>
          <dt className="text-text-muted">Contributions · rolling 365 days</dt>
          <dd>{data.activity?.contributions365d ?? "Not available"}</dd>
        </div>
        <div>
          <dt className="text-text-muted">Restricted contributions · separate from PRs</dt>
          <dd>{data.activity?.restrictedContributions365d ?? "Not available"}</dd>
        </div>
      </dl>
      <p className="mt-4 text-sm text-text-muted">{OSS_LIMITATIONS}</p>
      {!data.account?.ownershipVerifiedAt ? (
        <p className="mt-2 text-sm text-text-muted">
          Verify ownership in Edit Profile before PRs qualify.
        </p>
      ) : null}
      {own ? (
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <form action={resyncGithubForm}>
            <Button variant="secondary" type="submit" disabled={!data.account}>
              Request GitHub sync
            </Button>
          </form>
          {data.account?.handle ? (
            <Link
              className="text-sm text-accent-text underline"
              href={`/app/open-source/${encodeURIComponent(data.account.handle)}`}
            >
              View pull requests &amp; details
            </Link>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
export function OssLeaderboard({
  rows,
  basePath,
  ownRow,
  canSeeDetails,
}: {
  readonly rows: readonly OssLeaderboardRow[];
  readonly basePath: string;
  readonly ownRow: OssLeaderboardRow | undefined;
  readonly canSeeDetails: boolean;
}) {
  const row = (r: OssLeaderboardRow, pinned: boolean, index = 0): ReactNode => (
    <tr
      key={`${pinned ? "pinned" : "rank"}-${r.studentId || r.profileSlug || index}`}
      className="border-t border-border-subtle"
    >
      <td className="px-3 py-3 tabular-nums">{r.rank ?? "—"}</td>
      <th scope="row" className="min-w-40 px-3 py-3 text-left font-medium">
        {canSeeDetails ? (
          r.handle ? (
            <Link
              className="text-accent-text underline"
              href={`${basePath}/${encodeURIComponent(r.handle)}`}
            >
              {r.name}
            </Link>
          ) : (
            r.name
          )
        ) : r.profileSlug ? (
          <Link
            className="text-accent-text underline"
            href={`/app/students/${encodeURIComponent(r.profileSlug)}`}
            scroll={false}
          >
            {r.name}
          </Link>
        ) : (
          r.name
        )}
        {r.own ? (
          <span className="ml-2 text-xs text-text-muted">{pinned ? "You · pinned" : "You"}</span>
        ) : null}
        <p className="text-xs text-text-muted">{r.handle || "GitHub not linked"}</p>
      </th>
      {([r.merged, r.total, r.open, r.closed, r.reposCount, r.orgsCount] as const).map((v, i) => (
        <td className="px-3 py-3 tabular-nums" key={i}>
          {v ?? "—"}
        </td>
      ))}
    </tr>
  );
  return (
    <section className={card}>
      <h2 className="mb-3 text-lg font-semibold">Leaderboard</h2>
      <p className="mb-3 text-sm text-text-muted">
        Competition ranking. Equal scores share a rank; student ID keeps ties stable. — means no
        successful sync.
      </p>
      <div className="min-w-0 max-w-full overflow-x-auto" style={{ contain: "layout paint" }}>
        <table className="w-full text-sm">
          <caption className="sr-only">Qualifying public PR leaderboard</caption>
          <thead>
            <tr>
              {[
                "Rank",
                "Student",
                "Merged",
                "Total",
                "Open",
                "Closed (not merged)",
                "Repositories",
                "Organisations",
              ].map((h) => (
                <th key={h} scope="col" className="px-3 py-2 text-left whitespace-nowrap">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ownRow ? row(ownRow, true) : null}
            {rows.map((r, index) => row(r, false, index))}
          </tbody>
        </table>
      </div>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-text-muted">No students match these filters.</p>
      ) : null}
    </section>
  );
}
function PrOverrideForm({
  prId,
  zone,
  suffix,
  githubId,
}: {
  readonly prId: string;
  readonly zone: "admin" | "hq";
  readonly suffix: "mobile" | "table";
  readonly githubId: string;
}) {
  const id = `reason-${suffix}-${prId}`;
  return (
    <form
      action={disqualifyPrForm}
      className="flex flex-col gap-2"
      data-testid={`oss-override-${suffix}-${githubId}`}
    >
      <input type="hidden" name="prId" value={prId} />
      <input type="hidden" name="zone" value={zone} />
      <label className="text-xs" htmlFor={id}>
        Reason (required)
      </label>
      <input
        className="w-full rounded-control border border-border-strong bg-surface p-2 text-base sm:text-sm"
        id={id}
        name="reason"
        required
        minLength={1}
        maxLength={500}
      />
      <Button variant="danger" type="submit" size="sm">
        Disqualify PR
      </Button>
    </form>
  );
}

export function OssPrTable({
  prs,
  zone,
}: {
  readonly prs: readonly StoredPrView[];
  readonly zone?: "admin" | "hq";
}) {
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">Public GitHub pull requests</caption>
          <thead>
            <tr>
              {[
                "State",
                "Pull request",
                "Repository / organisation",
                "Dates",
                "Readiness eligibility",
                ...(zone ? ["Admin override"] : []),
              ].map((h) => (
                <th key={h} scope="col" className="px-3 py-2 text-left">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {prs.map(({ pr, repo, owner }) => (
              <tr className="border-t border-border-subtle" key={pr.githubId}>
                <td className="px-3 py-3">
                  <StatusChip
                    tone={pr.mergedAt ? "success" : pr.state === "open" ? "info" : "neutral"}
                  >
                    {pr.mergedAt ? "Merged" : pr.state === "open" ? "Open" : "Closed (not merged)"}
                  </StatusChip>
                </td>
                <td className="min-w-56 max-w-96 px-3 py-3">
                  <SafeExternalLink className="min-h-8" href={pr.htmlUrl}>
                    #{pr.number} {pr.title}
                  </SafeExternalLink>
                  {pr.isDraft ? <p className="text-xs text-text-muted">Draft</p> : null}
                  {pr.adminReason ? (
                    <p className="mt-2 break-words text-warning-text">
                      Admin disqualification: {pr.adminReason}
                    </p>
                  ) : null}
                </td>
                <td className="min-w-44 px-3 py-3">
                  <SafeExternalLink className="min-h-8" href={repo.htmlUrl}>
                    {repo.fullName}
                  </SafeExternalLink>
                  {owner.type === "Organization" ? (
                    <p>
                      <SafeExternalLink className="min-h-8" href={owner.htmlUrl}>
                        {owner.login}
                      </SafeExternalLink>
                    </p>
                  ) : null}
                </td>
                <td className="min-w-44 px-3 py-3 text-xs">
                  <p>Created {showDate(pr.ghCreatedAt)}</p>
                  <p>Updated {showDate(pr.ghUpdatedAt)}</p>
                  {pr.mergedAt ? (
                    <p>Merged {showDate(pr.mergedAt)}</p>
                  ) : pr.closedAt ? (
                    <p>Closed {showDate(pr.closedAt)}</p>
                  ) : null}
                </td>
                <td className="min-w-40 px-3 py-3">
                  {pr.qualifying && pr.mergedAt
                    ? "Counts toward readiness"
                    : pr.qualifying
                      ? "Qualifying · merge required"
                      : `Does not count${pr.disqualifyReason ? ` · ${pr.disqualifyReason.replaceAll("_", " ")}` : " · ownership unverified"}`}
                </td>
                {zone ? (
                  <td className="hidden min-w-56 px-3 py-3 sm:table-cell">
                    <PrOverrideForm
                      prId={pr.id}
                      zone={zone}
                      suffix="table"
                      githubId={pr.githubId}
                    />
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
        {prs.length === 0 ? (
          <p className="p-3 text-sm text-text-muted">No synced PRs yet.</p>
        ) : null}
      </div>
      {zone ? (
        <section className="mt-5 space-y-4 sm:hidden" aria-label="PR admin overrides">
          <h3 className="font-semibold">PR admin overrides</h3>
          {prs.map(({ pr }) => (
            <article className="rounded-control border border-border-subtle p-3" key={pr.id}>
              <h4 className="mb-3 text-sm font-medium">
                #{pr.number} {pr.title}
              </h4>
              <PrOverrideForm prId={pr.id} zone={zone} suffix="mobile" githubId={pr.githubId} />
            </article>
          ))}
        </section>
      ) : null}
    </>
  );
}
export function OssDetailView({
  data,
  zone,
}: {
  readonly data: OssDetail;
  readonly zone?: "admin" | "hq";
}) {
  const qualifying = data.prs.filter((r) => r.pr.qualifying);
  const grouped = (kind: "repo" | "org") =>
    [
      ...qualifying.reduce((groups, row) => {
        const key =
          kind === "repo"
            ? row.repo.fullName
            : row.owner.type === "Organization"
              ? row.owner.login
              : null;
        if (key) groups.set(key, (groups.get(key) ?? 0) + 1);
        return groups;
      }, new Map<string, number>()),
    ].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const now = new Date();
  const months: ActivityMonth[] = Array.from({ length: 12 }, (_, i) => {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + i, 1));
    const key = start.toISOString().slice(0, 7);
    return {
      month: key,
      prs: qualifying.filter((row) => row.pr.ghCreatedAt.toISOString().startsWith(key)).length,
    };
  });
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <OssSummary data={data} />
      <div className="grid gap-4 sm:grid-cols-2">
        {(["org", "repo"] as const).map((kind) => (
          <section className={card} key={kind}>
            <h2 className="font-semibold">By {kind === "org" ? "organisation" : "repository"}</h2>
            <ul className="mt-3 space-y-2 text-sm">
              {grouped(kind).map(([name, count]) => (
                <li className="flex justify-between gap-3" key={name}>
                  <span className="break-all">{name}</span>
                  <span>{count}</span>
                </li>
              ))}
            </ul>
            {!grouped(kind).length ? (
              <p className="mt-3 text-sm text-text-muted">No qualifying PRs.</p>
            ) : null}
          </section>
        ))}
      </div>
      <section className={card}>
        <h2 className="mb-4 font-semibold">12-month activity</h2>
        {data.sync?.lastSuccessAt ? (
          <OssActivityChart months={months} />
        ) : (
          <p className="text-sm text-text-muted">
            Activity will appear after the first successful sync.
          </p>
        )}
      </section>
      <section className={card}>
        <h2 className="mb-3 font-semibold">Pull requests</h2>
        <OssPrTable prs={data.prs} zone={zone} />
      </section>
    </div>
  );
}
