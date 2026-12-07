export interface ScoreRingProps {
  readonly score: number;
  readonly label: string;
}

export function ScoreRing({ score, label }: ScoreRingProps) {
  const percent = Math.max(0, Math.min(100, score));
  return (
    <div
      role="img"
      aria-label={`${label}: ${score.toFixed(1)} out of 100`}
      className="grid size-36 shrink-0 place-items-center rounded-full"
      style={{
        background: `conic-gradient(var(--primary-solid) ${percent}%, var(--border-strong) 0)`,
      }}
    >
      <div className="grid size-28 place-content-center rounded-full bg-card-bg text-center">
        <span aria-hidden="true" className="text-3xl font-semibold tabular-nums">
          {score.toFixed(1)}
        </span>
        <span aria-hidden="true" className="text-xs text-text-muted">
          out of 100
        </span>
      </div>
    </div>
  );
}
