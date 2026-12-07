import { ValidationError } from "../authz/errors";

export type WorkStatus = "draft" | "pending" | "verified" | "rejected" | "correction_pending";
export type WorkEvent =
  "edit" | "submit" | "withdraw" | "delete" | "request_correction" | "approve" | "reject";
export interface WorkState {
  readonly status: WorkStatus;
  readonly deletedAt: Date | null;
  readonly archivedAt: Date | null;
}
export type WorkTransition = WorkStatus | "deleted";
const TRANSITIONS: Readonly<
  Record<WorkStatus, Readonly<Partial<Record<WorkEvent, WorkTransition>>>>
> = {
  draft: { edit: "draft", submit: "pending", delete: "deleted" },
  pending: {
    edit: "pending",
    withdraw: "draft",
    approve: "verified",
    reject: "rejected",
    delete: "deleted",
  },
  verified: { request_correction: "correction_pending" },
  rejected: { edit: "pending", delete: "deleted" },
  correction_pending: { approve: "verified", reject: "rejected", delete: "deleted" },
};
export function transitionWork(state: WorkState, event: WorkEvent): WorkTransition {
  const next = TRANSITIONS[state.status][event];
  if (state.deletedAt || state.archivedAt || !next) {
    throw new ValidationError(`Cannot ${event} this work item.`);
  }
  return next;
}
