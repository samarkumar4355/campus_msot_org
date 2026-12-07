import { getDb, schema, type Executor } from "@campus-msot/db";

import { redact } from "../log";

export type AuditActor =
  | { kind: "system"; label: string; roles?: readonly string[] }
  | {
      kind: "user";
      userId: string;
      roles?: readonly string[];
      ipHash?: string | null;
      userAgent?: string | null;
    }
  | { kind: "anonymous"; ipHash?: string | null; userAgent?: string | null };

export interface WriteAuditInput {
  actor: AuditActor;
  action: string;
  entityType: string;
  entityId?: string | null;
  campusId?: string | null;
  before?: unknown;
  after?: unknown;
  meta?: unknown;
  requestId?: string | null;
}

export type AuditRow = typeof schema.auditLog.$inferSelect;

function sanitizeJsonValue(value: unknown): unknown {
  if (value === undefined) return null;
  return redact(value);
}

/**
 * Insert-only audit trail writer (plan.md §14.3, SEC-04). Sensitive keys in `before`, `after`,
 * and `meta` are redacted before persistence. Phase 5 wraps this inside `action()`.
 */
export async function writeAudit(
  input: WriteAuditInput,
  db: Executor = getDb(),
): Promise<AuditRow> {
  const action = input.action.trim();
  const entityType = input.entityType.trim();
  if (!action) throw new RangeError("audit action must be non-empty");
  if (!entityType) throw new RangeError("audit entityType must be non-empty");

  const actorUserId = input.actor.kind === "user" ? input.actor.userId : null;
  const actorRoles =
    input.actor.kind === "system"
      ? [input.actor.label, ...(input.actor.roles ?? [])]
      : input.actor.kind === "user"
        ? [...(input.actor.roles ?? [])]
        : ["anonymous"];
  const ipHash = input.actor.kind === "system" ? null : (input.actor.ipHash ?? null);
  const userAgent = input.actor.kind === "system" ? null : (input.actor.userAgent ?? null);

  const [row] = await db
    .insert(schema.auditLog)
    .values({
      actorUserId,
      actorRoles,
      campusId: input.campusId ?? null,
      action,
      entityType,
      entityId: input.entityId ?? null,
      before: sanitizeJsonValue(input.before),
      after: sanitizeJsonValue(input.after),
      meta: sanitizeJsonValue(input.meta),
      ipHash,
      userAgent,
      requestId: input.requestId ?? null,
    })
    .returning();

  if (!row) throw new Error("audit_log insert returned no row");
  return row;
}
