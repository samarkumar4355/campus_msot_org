import { z } from "zod";

import { getDb, type Executor } from "@campus-msot/db";

import { ForbiddenError, NotFoundError, type ActionRuntimeDeps, type Scope } from "../authz";
import { assertValidScope } from "../dal";
import { defineList, type ListQuery } from "../list/define";

export const VERIFICATION_FILTERS = {
  kind: z.string().regex(/^[a-z_]+$/),
  campusId: z.uuid(),
  batch: z.uuid(),
  section: z.uuid(),
  student: z.uuid(),
  status: z.enum(["pending", "correction_pending", "rejected", "verified", "draft", "all"]),
  olderThan: z.coerce.number().int().min(0).max(36500),
};
export const VERIFICATION_LIST = defineList({
  sortKeys: ["submittedAt"],
  defaultSort: { key: "submittedAt", dir: "asc" },
  filters: VERIFICATION_FILTERS,
});
export type VerificationQuery = ListQuery<"submittedAt", typeof VERIFICATION_FILTERS>;
export type VerificationFilters = VerificationQuery["filters"];
export interface QueueRow {
  id: string;
  kind: string;
  title: string;
  status: string;
  version: number;
  studentId: string;
  studentName: string;
  campusId: string;
  campusName: string;
  submittedAt: Date | null;
}
export interface QueueReview {
  reviewer: string;
  decidedAt: Date | null;
  version: number | null;
  decision: string;
  reason: string | null;
  privateNote?: string | null;
}
export interface QueueDetail {
  item: QueueRow;
  details: Readonly<Record<string, unknown>>;
  reviews: readonly QueueReview[];
  otherItems: readonly QueueRow[];
}
export interface QueueField {
  label: string;
  text: string;
  href?: string;
}
export interface QueueControl {
  name: string;
  label: string;
  type: "checkbox" | "rating" | "select";
  options?: readonly string[];
  initial?: string;
}
/** Adapters own reads and decisions; rendering is a serializable presentation contract. */
export interface QueueItemKind {
  key: string;
  label: string;
  list: (scope: Scope, filters: VerificationFilters, db: Executor) => Promise<readonly QueueRow[]>;
  detail: (scope: Scope, id: string, db: Executor) => Promise<QueueDetail>;
  render: (detail: QueueDetail) => readonly QueueField[];
  reviewControls: (detail: QueueDetail) => readonly QueueControl[];
  /** Legacy review handler; work items publish without review, so it is optional. */
  decisionHandler?: (input: unknown, deps?: ActionRuntimeDeps) => Promise<unknown>;
}
const registry = new Map<string, QueueItemKind>();
export function registerQueueItemKind(kind: QueueItemKind): void {
  // Next hot reload re-evaluates adapters while retaining the registry module.
  registry.set(kind.key, kind);
}
export function getQueueItemKind(key: string): QueueItemKind {
  const kind = registry.get(key);
  if (!kind) throw new NotFoundError("Queue kind not found.");
  return kind;
}
export function getQueueItemKinds(): readonly QueueItemKind[] {
  return [...registry.values()];
}
export function assertReviewScope(scope: Scope): void {
  assertValidScope(scope);
  if (!["super_admin", "campus_admin_staff", "campus_admin_student"].includes(scope.audience))
    throw new ForbiddenError("Only reviewers may read the queue.");
}
export async function listVerification(
  scope: Scope,
  filters: VerificationFilters = {},
  db: Executor = getDb(),
): Promise<QueueRow[]> {
  assertReviewScope(scope);
  const kinds = filters.kind ? [getQueueItemKind(filters.kind)] : getQueueItemKinds();
  const rows: QueueRow[] = [];
  for (const kind of kinds) rows.push(...(await kind.list(scope, filters, db)));
  return rows.sort(
    (a, b) =>
      (a.submittedAt?.getTime() ?? Infinity) - (b.submittedAt?.getTime() ?? Infinity) ||
      a.id.localeCompare(b.id),
  );
}
export async function getVerificationDetail(
  scope: Scope,
  kind: string,
  id: string,
  db: Executor = getDb(),
) {
  assertReviewScope(scope);
  if (!z.uuid().safeParse(id).success) throw new NotFoundError();
  return getQueueItemKind(kind).detail(scope, id, db);
}
