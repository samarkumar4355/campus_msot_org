export default function ProgrammingLoading() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading programming leaderboard">
      <div className="h-8 w-52 animate-pulse rounded-control bg-surface-sunken" />
      <div className="h-16 animate-pulse rounded-card bg-surface-sunken" />
      <div className="h-72 animate-pulse rounded-card bg-surface-sunken" />
    </div>
  );
}
