import { ValidationError } from "../authz/errors";

export type WorkStatus = "draft" | "pending" | "verified" | "rejected" | "correction_pending";
export type WorkEvent = "edit" | "submit" | "withdraw" | "delete";
export interface WorkState {
  readonly status: WorkStatus;
  readonly deletedAt: Date | null;
  readonly archivedAt: Date | null;
}
export type WorkTransition = WorkStatus | "deleted";
// No approval step: submitting publishes the item as "verified" (counted) straight away, and the
// student may edit or delete it afterwards. "pending", "rejected" and "correction_pending" remain
// only for rows created before approvals were removed (migration 0041 moves them on).
const TRANSITIONS: Readonly<
  Record<WorkStatus, Readonly<Partial<Record<WorkEvent, WorkTransition>>>>
> = {
  draft: { edit: "draft", submit: "verified", delete: "deleted" },
  pending: { edit: "verified", withdraw: "draft", delete: "deleted" },
  verified: { edit: "verified", withdraw: "draft", delete: "deleted" },
  rejected: { edit: "verified", delete: "deleted" },
  correction_pending: { delete: "deleted" },
};
export function transitionWork(state: WorkState, event: WorkEvent): WorkTransition {
  const next = TRANSITIONS[state.status][event];
  if (state.deletedAt || state.archivedAt || !next) {
    throw new ValidationError(`Cannot ${event} this work item.`);
  }
  return next;
}
