import { StatusChip } from "@/components/ui/status-chip";

export function DraftReviewBanner() {
  return (
    <div
      role="note"
      className="flex flex-wrap items-center gap-2 rounded-card border border-warning-border bg-warning-bg px-4 py-3 text-sm text-warning-fg"
    >
      <StatusChip tone="warning" size="sm">
        Draft
      </StatusChip>
      <span>Draft, pending owner and legal review (OQ-24).</span>
    </div>
  );
}
