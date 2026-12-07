export default function StudentMemberProfileLoading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading student profile">
      <div className="h-8 w-56 animate-pulse rounded bg-surface-sunken" />
      <div className="h-32 animate-pulse rounded-card border border-border-subtle bg-card-bg" />
      <div className="grid gap-4 md:grid-cols-2">
        <div className="h-44 animate-pulse rounded-card border border-border-subtle bg-card-bg" />
        <div className="h-44 animate-pulse rounded-card border border-border-subtle bg-card-bg" />
      </div>
    </div>
  );
}
