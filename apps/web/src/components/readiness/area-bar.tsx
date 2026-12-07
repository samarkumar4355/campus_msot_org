export interface AreaBarProps {
  readonly label: string;
  readonly score: number;
  readonly max: number;
  readonly cohortAverage: number | null;
}

export function AreaBar({ label, score, max, cohortAverage }: AreaBarProps) {
  const percent = max > 0 ? Math.max(0, Math.min(100, (score / max) * 100)) : 0;
  const averagePercent =
    cohortAverage === null || max <= 0
      ? null
      : Math.max(0, Math.min(100, (cohortAverage / max) * 100));
  return (
    <div>
      <div className="flex justify-between gap-2 text-sm">
        <span>{label}</span>
        <span className="tabular-nums">
          {score.toFixed(1)} / {max.toFixed(1)}
        </span>
      </div>
      <div
        role="img"
        aria-label={`${label}: ${score.toFixed(1)} of ${max.toFixed(1)}; cohort average ${cohortAverage === null ? "not available" : cohortAverage.toFixed(1)}`}
        className="relative mt-2 h-3 overflow-visible rounded-full bg-neutral-bg"
      >
        <div className="h-full rounded-full bg-primary-solid" style={{ width: `${percent}%` }} />
        {averagePercent !== null ? (
          <span
            aria-hidden="true"
            className="absolute -top-1 h-5 w-0.5 bg-foreground"
            style={{ left: `${averagePercent}%` }}
          />
        ) : null}
      </div>
      {cohortAverage !== null ? (
        <p className="mt-1 text-xs text-text-muted">Cohort average: {cohortAverage.toFixed(1)}</p>
      ) : null}
    </div>
  );
}
