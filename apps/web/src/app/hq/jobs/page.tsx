import Link from "next/link";

import { RETRYABLE_JOB_QUEUES } from "@campus-msot/core/jobs";
import { PLATFORM_LABELS } from "@campus-msot/core/profiles";
import { FAILURE_REASON_LABELS } from "@campus-msot/integrations";

import { RetryForm } from "./retry-form";

import type { Metadata } from "next";

import { ExportMenu } from "@/components/exports/export-menu";
import { PermissionDenied } from "@/components/ui/feedback";
import { Notice } from "@/components/ui/notice";
import { StatusChip } from "@/components/ui/status-chip";
import { formatAbsolute } from "@/lib/format-time";
import { loadJobsPage } from "@/lib/jobs-page";
import { checkHqZoneAccess } from "@/lib/zone-guards";

const CANARY_REASON_LABELS: Readonly<Record<string, string>> = {
  ...FAILURE_REASON_LABELS,
  unexpected_shape: "The canary profile came back in an unexpected shape.",
  timeout: "The canary did not finish in time.",
  exception: "The canary run failed; see worker logs.",
};

export const metadata: Metadata = {
  title: "Jobs · Mirai HQ",
  robots: { index: false, follow: false },
};

interface JobsPageProps {
  readonly searchParams: Promise<{ readonly retried?: string }>;
}

export default async function JobsPage({ searchParams }: JobsPageProps) {
  const access = await checkHqZoneAccess();
  if (!access.allowed) return <PermissionDenied whoCanSee={access.whoCanSee} />;
  const data = await loadJobsPage(access.data.viewer);
  if (data.status !== "ok") return <PermissionDenied whoCanSee="Mirai HQ Super Admins." />;
  const { dashboard } = data;
  const params = await searchParams;
  const now = dashboard.observedAt.getTime();
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap gap-3">
            {["queues", "runs", "failures", "workers", "adapters"].map((key) => (
              <ExportMenu
                key={key}
                csvLabel={`Export ${key} CSV`}
                csvHref={`/api/v1/exports/jobs.${key}.csv`}
              />
            ))}
          </div>
          <h1 className="text-2xl font-semibold">Jobs</h1>
          <p className="text-sm text-text-muted">
            Queue activity, worker health and recent runs. All times are IST.
          </p>
        </div>
        <Link href="/hq/jobs" className="underline">
          Refresh
        </Link>
      </div>
      {params.retried === "1" ? <Notice>Job queued for another run.</Notice> : null}
      <section aria-labelledby="worker-health" className="flex flex-col gap-3">
        <h2 id="worker-health" className="text-lg font-semibold">
          Workers
        </h2>
        {dashboard.workers.length === 0 ? (
          <p>No worker heartbeat recorded. Start the worker to process queued jobs.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {dashboard.workers.map((worker) => (
              <li
                key={worker.id}
                className="break-words rounded-card border border-border-subtle p-3"
              >
                <span className="font-mono text-xs">{worker.id}</span>
                <p>
                  {worker.stoppedAt
                    ? "Stopped"
                    : now - worker.lastSeenAt.getTime() > 45_000
                      ? "Heartbeat overdue"
                      : "Running"}{" "}
                  · Last heartbeat {formatAbsolute(worker.lastSeenAt)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="adapter-health" className="flex flex-col gap-2">
        <h2 id="adapter-health" className="text-lg font-semibold">
          Adapters
        </h2>
        {dashboard.adapters.length === 0 ? (
          <p>No adapters registered.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2" data-testid="adapter-health">
            {dashboard.adapters.map((adapter) => (
              <li
                key={adapter.platform}
                className="flex flex-col gap-1 rounded-card border border-border-subtle p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{PLATFORM_LABELS[adapter.platform]}</span>
                  <StatusChip
                    tone={
                      !adapter.lastCanaryAt ? "neutral" : adapter.degraded ? "warning" : "success"
                    }
                    size="sm"
                  >
                    {!adapter.lastCanaryAt
                      ? "Awaiting canary"
                      : adapter.degraded
                        ? "Degraded"
                        : "Healthy"}
                  </StatusChip>
                </div>
                <p className="text-sm text-text-muted">
                  {adapter.lastCanaryAt
                    ? `Last canary ${formatAbsolute(adapter.lastCanaryAt)}`
                    : "Canary has not run yet"}
                  {adapter.lastCanaryOkAt && adapter.degraded
                    ? ` · last passed ${formatAbsolute(adapter.lastCanaryOkAt)}`
                    : ""}
                </p>
                {adapter.degraded && adapter.failureReason ? (
                  <p className="text-sm">
                    {CANARY_REASON_LABELS[adapter.failureReason] ?? "Canary failed."} Students keep
                    their last good data.
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="queue-counts" className="flex flex-col gap-3">
        <h2 id="queue-counts" className="text-lg font-semibold">
          Queues
        </h2>
        {dashboard.queues.length === 0 ? (
          <p>No queues registered.</p>
        ) : (
          <div
            role="region"
            aria-label="Queue counts"
            tabIndex={0}
            className="overflow-x-auto rounded-card border border-border-subtle"
          >
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Job counts by queue and state</caption>
              <thead>
                <tr>
                  {[
                    "Queue",
                    "Queued",
                    "Retrying",
                    "Active",
                    "Completed",
                    "Failed",
                    "Cancelled",
                  ].map((label) => (
                    <th key={label} scope="col" className="p-3">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dashboard.queues.map((queue) => (
                  <tr key={queue.name} className="border-t border-border-subtle">
                    <th scope="row" className="p-3">
                      {queue.name}
                    </th>
                    {[
                      queue.created,
                      queue.retry,
                      queue.active,
                      queue.completed,
                      queue.failed,
                      queue.cancelled,
                    ].map((count, index) => (
                      <td key={index} className="p-3 tabular-nums">
                        {count}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section aria-labelledby="recent-failures" className="flex flex-col gap-3">
        <h2 id="recent-failures" className="text-lg font-semibold">
          Recent failures
        </h2>
        {dashboard.failures.length === 0 ? (
          <p>No failed jobs.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {dashboard.failures.map((run) => (
              <li
                key={run.id}
                data-testid="failed-job"
                className="flex min-w-0 flex-wrap items-start justify-between gap-3 rounded-card border border-border-subtle p-4"
              >
                <div className="min-w-0 break-words">
                  <h3 className="font-semibold">{run.name}</h3>
                  <p className="font-mono text-xs">{run.id}</p>
                  <p>{run.reason}</p>
                </div>
                {RETRYABLE_JOB_QUEUES.filter((queue) => queue === run.name).map((queue) => (
                  <RetryForm key={queue} jobId={run.id} queue={queue} />
                ))}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="recent-runs" className="flex flex-col gap-3">
        <h2 id="recent-runs" className="text-lg font-semibold">
          Recent runs
        </h2>
        {dashboard.runs.length === 0 ? (
          <p>No jobs have been queued yet.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {dashboard.runs.map((run) => (
              <li
                key={run.id}
                data-testid="job-run"
                className="flex min-w-0 flex-wrap items-start justify-between gap-3 rounded-card border border-border-subtle p-4"
              >
                <div className="min-w-0 break-words">
                  <h3 className="font-semibold">
                    {run.name} · {run.state}
                  </h3>
                  <p className="font-mono text-xs">{run.id}</p>
                  <p className="text-sm">
                    {run.attempts} attempts · Queued {formatAbsolute(run.createdAt)}
                  </p>
                  {run.reason ? <p className="text-sm text-danger-fg">{run.reason}</p> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
