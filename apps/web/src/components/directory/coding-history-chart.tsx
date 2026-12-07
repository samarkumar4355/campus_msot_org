"use client";

import { useState } from "react";

interface Point {
  readonly at: Date;
  readonly rating: number | null;
  readonly solvedTotal: number | null;
}

export function CodingHistoryChart({
  platform,
  history,
}: {
  readonly platform: string;
  readonly history: readonly Point[];
}) {
  const [period, setPeriod] = useState<"week" | "month" | "year">("month");
  const [metric, setMetric] = useState<"rating" | "solvedTotal">("rating");
  const [now] = useState(() => Date.now());
  const cutoff = now - (period === "week" ? 7 : period === "month" ? 30 : 365) * 86_400_000;
  const points = history.filter(
    (point) => new Date(point.at).getTime() >= cutoff && point[metric] !== null,
  );
  const max = Math.max(1, ...points.map((point) => point[metric] ?? 0));
  return (
    <div className="mt-4 border-t border-border-subtle pt-4">
      <div className="flex flex-wrap gap-2">
        <label className="text-sm">
          Period{" "}
          <select
            aria-label={`${platform} chart period`}
            value={period}
            onChange={(event) => setPeriod(event.target.value as typeof period)}
            className="rounded-control border border-border-subtle bg-surface p-1"
          >
            <option value="week">Week</option>
            <option value="month">Month</option>
            <option value="year">Year</option>
          </select>
        </label>
        <label className="text-sm">
          Metric{" "}
          <select
            aria-label={`${platform} chart metric`}
            value={metric}
            onChange={(event) => setMetric(event.target.value as typeof metric)}
            className="rounded-control border border-border-subtle bg-surface p-1"
          >
            <option value="rating">Rating</option>
            <option value="solvedTotal">Solved</option>
          </select>
        </label>
      </div>
      {points.length ? (
        <div
          role="img"
          aria-label={`${platform} ${metric === "rating" ? "rating" : "solved problems"} history for the past ${period}`}
          className="mt-3 flex h-28 items-end gap-1 overflow-x-auto border-b border-border-subtle"
        >
          {points.map((point, index) => (
            <div
              key={`${new Date(point.at).toISOString()}-${index}`}
              title={`${new Date(point.at).toLocaleDateString()}: ${point[metric]}`}
              className="min-w-2 flex-1 rounded-t-sm bg-accent-text"
              style={{ height: `${Math.max(3, ((point[metric] ?? 0) / max) * 100)}%` }}
            />
          ))}
        </div>
      ) : (
        <p className="mt-2 text-sm text-text-muted">
          No recorded {metric === "rating" ? "rating" : "solved problem"} snapshots in this period.
        </p>
      )}
      <p className="mt-2 text-xs text-text-muted">
        Weekly snapshots; each bar shows a recorded total, not problems solved in that period.
      </p>
    </div>
  );
}
