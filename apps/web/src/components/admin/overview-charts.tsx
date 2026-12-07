"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import type { OverviewCoding, OverviewReadiness } from "@campus-msot/core/dal";

interface OverviewChartsProps {
  readonly readiness: OverviewReadiness;
  readonly coding: OverviewCoding;
}

export function OverviewCharts({ readiness, coding }: OverviewChartsProps) {
  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-2" aria-hidden="true">
      <div className="min-w-0 rounded-card border border-border-subtle bg-card-bg p-4">
        <p className="mb-3 font-medium">Readiness by batch</p>
        {readiness.batches.length ? (
          <ResponsiveContainer width="100%" height={280} minWidth={0}>
            <BarChart data={readiness.batches} accessibilityLayer={false}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} width={32} />
              <Tooltip />
              <Legend />
              <Bar
                isAnimationActive={false}
                dataKey="ready"
                name="Ready"
                stackId="readiness"
                fill="var(--ready-fg)"
              />
              <Bar
                isAnimationActive={false}
                dataKey="almost"
                name="Almost"
                stackId="readiness"
                fill="var(--almost-fg)"
              />
              <Bar
                isAnimationActive={false}
                dataKey="needsWork"
                name="Needs Work"
                stackId="readiness"
                fill="var(--needs-work-fg)"
              />
              <Bar
                isAnimationActive={false}
                dataKey="unscored"
                name="No score"
                stackId="readiness"
                fill="var(--text-muted)"
              />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <p>No active enrolled students yet.</p>
        )}
      </div>
      <div className="min-w-0 rounded-card border border-border-subtle bg-card-bg p-4">
        <p className="mb-3 font-medium">Linked coding accounts (%)</p>
        {coding.total ? (
          <ResponsiveContainer width="100%" height={280} minWidth={0}>
            <BarChart data={coding.platforms} layout="vertical" accessibilityLayer={false}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis type="number" domain={[0, 100]} />
              <YAxis type="category" dataKey="platform" width={85} tick={{ fontSize: 11 }} />
              <Tooltip />
              <Bar
                isAnimationActive={false}
                dataKey="percent"
                name="Linked (%)"
                fill="var(--primary-solid)"
              />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <p>No active students yet.</p>
        )}
      </div>
    </div>
  );
}
