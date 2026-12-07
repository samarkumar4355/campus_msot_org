"use client";

import { useMemo, useState } from "react";

import type { ActivityHeatmapDay } from "@campus-msot/core/dal";

interface ActivityHeatmapProps {
  readonly title: string;
  readonly unitLabel?: string;
  readonly days: readonly ActivityHeatmapDay[] | null | undefined;
  readonly emptyMessage?: string;
}

const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function toDateKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function cellLevelClass(count: number, max: number): string {
  if (count <= 0) return "bg-surface-raised border border-border-subtle/60";
  const ratio = count / Math.max(1, max);
  if (ratio <= 0.25) return "bg-emerald-900/50 dark:bg-emerald-950 border border-emerald-700/40";
  if (ratio <= 0.5) return "bg-emerald-700/75 dark:bg-emerald-800 border border-emerald-600/50";
  if (ratio <= 0.75) return "bg-emerald-500/85 dark:bg-emerald-600 border border-emerald-500/60";
  return "bg-emerald-400 dark:bg-emerald-400 border border-emerald-300/80";
}

export function ActivityHeatmap({
  title,
  unitLabel = "submissions",
  days,
  emptyMessage = "Daily activity heatmap is not available yet for this platform.",
}: ActivityHeatmapProps) {
  const [hovered, setHovered] = useState<ActivityHeatmapDay | null>(null);
  const [todayUtc] = useState(() => {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  });

  const grid = useMemo(() => {
    if (!days || days.length === 0) return null;

    const map = new Map<string, number>();
    let totalCount = 0;
    let activeDays = 0;
    let maxCount = 0;
    for (const d of days) {
      const prev = map.get(d.date) ?? 0;
      const next = prev + Math.max(0, d.count);
      map.set(d.date, next);
    }

    // Build 52 weeks ending on the Saturday of the current week (364 days)
    const endDayOfWeek = todayUtc.getUTCDay(); // 0=Sun..6=Sat
    const start = new Date(todayUtc.getTime() - (51 * 7 + endDayOfWeek) * 86_400_000);

    const weeks: {
      readonly monthLabel: string | null;
      readonly cells: readonly (ActivityHeatmapDay | null)[];
    }[] = [];

    let lastMonth = -1;
    let currentStreak = 0;
    let maxStreak = 0;

    for (let w = 0; w < 52; w++) {
      const cells: (ActivityHeatmapDay | null)[] = [];
      let monthLabel: string | null = null;
      for (let d = 0; d < 7; d++) {
        const cur = new Date(start.getTime() + (w * 7 + d) * 86_400_000);
        if (cur.getTime() > todayUtc.getTime()) {
          cells.push(null);
          continue;
        }
        if (d === 0) {
          const m = cur.getUTCMonth();
          if (m !== lastMonth) {
            monthLabel = MONTH_SHORT[m] ?? null;
            lastMonth = m;
          }
        }
        const key = toDateKey(cur);
        const count = map.get(key) ?? 0;
        if (count > 0) {
          totalCount += count;
          activeDays += 1;
          currentStreak += 1;
          if (currentStreak > maxStreak) maxStreak = currentStreak;
          if (count > maxCount) maxCount = count;
        } else {
          currentStreak = 0;
        }
        cells.push({ date: key, count });
      }
      weeks.push({ monthLabel, cells });
    }

    return { weeks, totalCount, activeDays, maxStreak, maxCount };
  }, [days, todayUtc]);

  return (
    <div className="mt-5 border-t border-border-subtle pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">{title}</h4>
        {grid ? (
          <div className="flex flex-wrap gap-3 text-xs text-text-muted tabular-nums">
            <span>
              <strong className="font-semibold text-foreground">{grid.totalCount}</strong>{" "}
              {unitLabel} (past year)
            </span>
            <span>
              Active days:{" "}
              <strong className="font-semibold text-foreground">{grid.activeDays}</strong>
            </span>
            <span>
              Max streak:{" "}
              <strong className="font-semibold text-foreground">{grid.maxStreak}d</strong>
            </span>
          </div>
        ) : null}
      </div>

      {!grid ? (
        <p className="mt-2 text-sm text-text-muted">{emptyMessage}</p>
      ) : (
        <div className="mt-3 space-y-2">
          <div className="overflow-x-auto pb-1">
            <div className="inline-flex flex-col gap-1">
              <div className="flex pl-8 text-[10px] text-text-muted">
                {grid.weeks.map((week, idx) => (
                  <span key={idx} className="w-[13px] shrink-0 text-left">
                    {week.monthLabel ?? ""}
                  </span>
                ))}
              </div>
              <div className="flex gap-1">
                <div className="flex w-7 shrink-0 flex-col justify-between py-0.5 text-[10px] text-text-muted">
                  <span></span>
                  <span>Mon</span>
                  <span></span>
                  <span>Wed</span>
                  <span></span>
                  <span>Fri</span>
                  <span></span>
                </div>
                <div
                  role="img"
                  aria-label={`${title}: ${grid.totalCount} ${unitLabel} across ${grid.activeDays} active days in the past year`}
                  className="flex gap-[3px]"
                >
                  {grid.weeks.map((week, wIdx) => (
                    <div key={wIdx} className="flex flex-col gap-[3px]">
                      {week.cells.map((cell, dIdx) =>
                        cell ? (
                          <button
                            key={cell.date}
                            type="button"
                            title={`${cell.date}: ${cell.count} ${unitLabel}`}
                            aria-label={`${cell.date}: ${cell.count} ${unitLabel}`}
                            onMouseEnter={() => setHovered(cell)}
                            onFocus={() => setHovered(cell)}
                            onMouseLeave={() => setHovered(null)}
                            className={`h-[10px] w-[10px] rounded-[2px] transition-transform hover:scale-125 focus:ring-1 focus:ring-accent-text focus:outline-none ${cellLevelClass(cell.count, grid.maxCount)}`}
                          />
                        ) : (
                          <span key={`empty-${wIdx}-${dIdx}`} className="h-[10px] w-[10px]" />
                        ),
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
            <span className="tabular-nums">
              {hovered
                ? `${hovered.date}: ${hovered.count} ${unitLabel}`
                : "Hover or focus a day cell to inspect daily activity."}
            </span>
            <div className="flex items-center gap-1">
              <span>Less</span>
              {[0, 0.2, 0.45, 0.7, 1].map((lvl, idx) => (
                <span
                  key={idx}
                  className={`inline-block h-[10px] w-[10px] rounded-[2px] ${cellLevelClass(
                    lvl === 0 ? 0 : Math.ceil(lvl * 10),
                    10,
                  )}`}
                />
              ))}
              <span>More</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
