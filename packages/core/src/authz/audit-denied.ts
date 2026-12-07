import { getDb, type Executor } from "@campus-msot/db";

import { writeAudit, type AuditActor } from "../audit";
import { consume, hashRateLimitKey, type RateLimitStore } from "../ratelimit";

import type { Module, Viewer } from "./types";

export const AUTHZ_DENIED_RATE_LIMIT = {
  /** Max `authz.denied` rows written per (actor, action, requestedCampusId) inside one window. */
  limit: 5,
  windowSec: 60,
} as const;

export interface AuthzDeniedInput {
  readonly viewer: Viewer;
  readonly actionKey: string;
  readonly module: Module;
  readonly assignedCampusId?: string | null;
  readonly requestedCampusId?: string | null;
  readonly entityType?: string;
  readonly entityId?: string | null;
  readonly detail?: string;
  readonly reason?: string;
  readonly requestId?: string | null;
  readonly ipHash?: string | null;
  readonly userAgent?: string | null;
}

export interface RecordAuthzDeniedOptions {
  readonly db?: Executor;
  readonly store?: RateLimitStore;
  readonly now?: Date;
  readonly secret?: string;
  readonly limit?: number;
  readonly windowSec?: number;
}

function actorFromViewer(
  viewer: Viewer,
  ipHash?: string | null,
  userAgent?: string | null,
): AuditActor {
  if (!viewer.authenticated) {
    return { kind: "anonymous", ipHash: ipHash ?? null, userAgent: userAgent ?? null };
  }
  const roles = [
    ...viewer.grants.map((g) => (g.role === "campus_admin" ? `${g.role}:${g.title}` : g.role)),
    ...(viewer.student ? ["student"] : []),
  ];
  return {
    kind: "user",
    userId: viewer.userId,
    roles,
    ipHash: ipHash ?? null,
    userAgent: userAgent ?? null,
  };
}

/**
 * Record a rate-limited, aggregated `authz.denied` audit entry for DS-1 scope violations
 * (plan.md §4.6 DS-1, §14.3). Returns `true` when a row was written and `false` when suppressed by
 * the aggregation window.
 */
export async function recordAuthzDenied(
  input: AuthzDeniedInput,
  options: RecordAuthzDeniedOptions = {},
): Promise<boolean> {
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();
  const limit = options.limit ?? AUTHZ_DENIED_RATE_LIMIT.limit;
  const windowSec = options.windowSec ?? AUTHZ_DENIED_RATE_LIMIT.windowSec;

  const actorKey = input.viewer.authenticated ? input.viewer.userId : (input.ipHash ?? "anonymous");
  const targetKey = input.requestedCampusId ?? input.entityId ?? "unknown";
  const bucketKey = hashRateLimitKey(
    "authz-denied",
    `${actorKey}|${input.actionKey}|${targetKey}`,
    options.secret,
  );

  const rateResult = await consume(bucketKey, limit, windowSec, {
    ...(options.store ? { store: options.store } : { db }),
    now,
  });
  if (!rateResult.allowed) return false;

  await writeAudit(
    {
      actor: actorFromViewer(input.viewer, input.ipHash, input.userAgent),
      action: "authz.denied",
      entityType: input.entityType ?? input.module,
      entityId: input.entityId ?? null,
      campusId: input.assignedCampusId ?? null,
      meta: {
        reason: input.reason ?? "campus_scope_mismatch",
        actionKey: input.actionKey,
        module: input.module,
        assignedCampusId: input.assignedCampusId ?? null,
        requestedCampusId: input.requestedCampusId ?? null,
        detail: input.detail ?? null,
      },
      requestId: input.requestId ?? null,
    },
    db,
  );

  return true;
}
