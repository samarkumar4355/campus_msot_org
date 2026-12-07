"use client";

import { useMemo, useState } from "react";

interface Point {
  readonly at: Date;
  readonly rating: number | null;
  readonly solvedTotal: number | null;
}

type Period = "week" | "month" | "year";
type Metric = "rating" | "solvedTotal";

const PERIOD_LABELS: Readonly<Record<Period, string>> = {
  week: "Week",
  month: "Month",
  year: "Year",
};

function formatShortDate(date: Date): string {
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "2-digit" });
}

export function CodingHistoryChart({
  platform,
  history,
}: {
  readonly platform: string;
  readonly history: readonly Point[];
}) {
  const [period, setPeriod] = useState<Period>("year");
  const [metric, setMetric] = useState<Metric>("rating");
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [now] = useState(() => Date.now());

  const points = useMemo(() => {
    const cutoff = now - (period === "week" ? 7 : period === "month" ? 30 : 365) * 86_400_000;
    return history
      .map((point) => ({
        at: new Date(point.at),
        value: point[metric],
      }))
      .filter(
        (point): point is { at: Date; value: number } =>
          point.at.getTime() >= cutoff && point.value !== null,
      )
      .sort((a, b) => a.at.getTime() - b.at.getTime());
  }, [history, metric, now, period]);

  const stats = useMemo(() => {
    if (points.length === 0) return null;
    const values = points.map((p) => p.value);
    const first = values[0] ?? 0;
    const latest = values[values.length - 1] ?? 0;
    const min = Math.min(...values);
    const max = Math.max(...values);
    const delta = latest - first;
    return { first, latest, min, max, delta };
  }, [points]);

  // SVG chart layout
  const width = 640;
  const height = 210;
  const padLeft = 52;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 32;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const chartData = useMemo(() => {
    if (!stats || points.length === 0) return null;
    const span = stats.max - stats.min;
    const padding =
      span === 0 ? Math.max(10, Math.round(stats.max * 0.05)) : Math.ceil(span * 0.12);
    const yMin = Math.max(0, stats.min - padding);
    const yMax = stats.max + padding;
    const yRange = Math.max(1, yMax - yMin);

    const coords = points.map((pt, idx) => {
      const x =
        points.length === 1 ? padLeft + plotW / 2 : padLeft + (idx / (points.length - 1)) * plotW;
      const y = padTop + plotH - ((pt.value - yMin) / yRange) * plotH;
      const prevValue = idx > 0 ? (points[idx - 1]?.value ?? null) : null;
      return {
        ...pt,
        x,
        y,
        stepDelta: prevValue === null ? null : pt.value - prevValue,
      };
    });

    const linePath = coords.map((c, i) => `${i === 0 ? "M" : "L"} ${c.x} ${c.y}`).join(" ");
    const areaPath =
      coords.length > 1
        ? `${linePath} L ${coords[coords.length - 1]?.x ?? padLeft} ${padTop + plotH} L ${coords[0]?.x ?? padLeft} ${padTop + plotH} Z`
        : "";

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
      y: padTop + plotH - t * plotH,
      label: Math.round(yMin + t * yRange),
    }));

    const xTickIndices =
      coords.length <= 4
        ? coords.map((_, i) => i)
        : [
            0,
            Math.floor((coords.length - 1) / 3),
            Math.floor(((coords.length - 1) * 2) / 3),
            coords.length - 1,
          ];

    return { coords, linePath, areaPath, yTicks, xTickIndices };
  }, [plotH, plotW, points, stats]);

  const focusedPoint =
    chartData && activeIndex !== null && chartData.coords[activeIndex]
      ? chartData.coords[activeIndex]
      : (chartData?.coords[chartData.coords.length - 1] ?? null);

  const metricLabel = metric === "rating" ? "Rating" : "Solved problems";

  return (
    <div className="mt-5 border-t border-border-subtle pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold">{metricLabel} graph</h4>
          <p className="text-xs text-text-muted">
            {platform.charAt(0).toUpperCase() + platform.slice(1)} progression (
            {PERIOD_LABELS[period]})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label={`${platform} chart metric`}
            className="inline-flex rounded-full border border-border-subtle bg-surface p-1 text-xs"
          >
            {(
              [
                ["rating", "Rating"],
                ["solvedTotal", "Solved"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setMetric(key);
                  setActiveIndex(null);
                }}
                className={
                  metric === key
                    ? "rounded-full bg-accent-text px-3 py-1 font-medium text-surface"
                    : "rounded-full px-3 py-1 text-text-muted hover:text-foreground"
                }
              >
                {label}
              </button>
            ))}
          </div>

          <div
            role="group"
            aria-label={`${platform} chart period`}
            className="inline-flex rounded-full border border-border-subtle bg-surface p-1 text-xs"
          >
            {(["week", "month", "year"] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  setPeriod(p);
                  setActiveIndex(null);
                }}
                className={
                  period === p
                    ? "rounded-full bg-accent-text px-3 py-1 font-medium text-surface"
                    : "rounded-full px-3 py-1 text-text-muted hover:text-foreground"
                }
              >
                {PERIOD_LABELS[p]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {stats && chartData ? (
        <div className="mt-3 space-y-3">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl border border-border-subtle bg-surface px-3.5 py-2.5">
              <p className="text-[11px] text-text-muted">Current</p>
              <p className="text-base font-semibold tabular-nums">{stats.latest}</p>
            </div>
            <div className="rounded-xl border border-border-subtle bg-surface px-3.5 py-2.5">
              <p className="text-[11px] text-text-muted">Peak ({PERIOD_LABELS[period]})</p>
              <p className="text-base font-semibold tabular-nums">{stats.max}</p>
            </div>
            <div className="rounded-xl border border-border-subtle bg-surface px-3.5 py-2.5">
              <p className="text-[11px] text-text-muted">Change ({PERIOD_LABELS[period]})</p>
              <p
                className={`text-base font-semibold tabular-nums ${
                  stats.delta > 0
                    ? "text-emerald-500"
                    : stats.delta < 0
                      ? "text-red-500"
                      : "text-foreground"
                }`}
              >
                {stats.delta > 0 ? `+${stats.delta}` : stats.delta}
              </p>
            </div>
            <div className="rounded-xl border border-border-subtle bg-surface px-3.5 py-2.5">
              <p className="text-[11px] text-text-muted">Selected point</p>
              <p className="text-xs font-medium tabular-nums">
                {focusedPoint
                  ? `${formatShortDate(focusedPoint.at)}: ${focusedPoint.value}${
                      focusedPoint.stepDelta !== null
                        ? ` (${focusedPoint.stepDelta >= 0 ? "+" : ""}${focusedPoint.stepDelta})`
                        : ""
                    }`
                  : "—"}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-border-subtle bg-surface p-3">
            <svg
              role="img"
              aria-label={`${platform} ${metricLabel.toLowerCase()} graph for the past ${period}`}
              viewBox={`0 0 ${width} ${height}`}
              className="h-52 w-full"
            >
              <defs>
                <linearGradient id={`grad-${platform}-${metric}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="currentColor" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="currentColor" stopOpacity="0.02" />
                </linearGradient>
              </defs>

              {chartData.yTicks.map((tick) => (
                <g key={tick.y}>
                  <line
                    x1={padLeft}
                    x2={width - padRight}
                    y1={tick.y}
                    y2={tick.y}
                    stroke="currentColor"
                    strokeOpacity="0.14"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={padLeft - 8}
                    y={tick.y + 4}
                    textAnchor="end"
                    fontSize="11"
                    fill="currentColor"
                    opacity="0.65"
                  >
                    {tick.label}
                  </text>
                </g>
              ))}

              {chartData.areaPath ? (
                <path
                  d={chartData.areaPath}
                  fill={`url(#grad-${platform}-${metric})`}
                  className="text-accent-text"
                />
              ) : null}

              <path
                d={chartData.linePath}
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinejoin="round"
                strokeLinecap="round"
                className="text-accent-text"
              />

              {chartData.coords.map((pt, idx) => {
                const isSelected = activeIndex === idx;
                return (
                  <g key={`${pt.at.toISOString()}-${idx}`}>
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isSelected ? 6 : 4}
                      fill="currentColor"
                      className="cursor-pointer text-accent-text transition-all"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => setActiveIndex(idx)}
                    >
                      <title>{`${formatShortDate(pt.at)}: ${pt.value}`}</title>
                    </circle>
                  </g>
                );
              })}

              {chartData.xTickIndices.map((idx) => {
                const pt = chartData.coords[idx];
                if (!pt) return null;
                return (
                  <text
                    key={`x-${idx}`}
                    x={pt.x}
                    y={height - 10}
                    textAnchor="middle"
                    fontSize="11"
                    fill="currentColor"
                    opacity="0.65"
                  >
                    {formatShortDate(pt.at)}
                  </text>
                );
              })}
            </svg>
          </div>
        </div>
      ) : (
        <p className="mt-2 text-sm text-text-muted">
          No recorded {metricLabel.toLowerCase()} snapshots in the past {period}.
        </p>
      )}

      <p className="mt-2 text-xs text-text-muted">
        Based on stored weekly snapshots; each point shows the recorded {metricLabel.toLowerCase()}{" "}
        on that date (not daily deltas).
      </p>
    </div>
  );
}
