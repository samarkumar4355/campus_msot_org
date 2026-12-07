import { and, eq, inArray } from "drizzle-orm";

import { campusCondition, schema, type Executor } from "@campus-msot/db";

import { getAcademicRecord, type AcademicRecordView } from "../academics/read";
import { NotFoundError, project, type EntityKey, type Scope } from "../authz";
import { assertValidScope } from "../dal";
import { createPostgresRateLimitStore, hashRateLimitKey } from "../ratelimit";
import { formatIstIso } from "./csv";

type OwnRecord = Record<string, unknown>;
export interface OwnDataExport {
  version: 1;
  generatedAt: string;
  profile: OwnRecord;
  links: OwnRecord[];
  work: Record<string, OwnRecord[]>;
  metrics: Record<string, OwnRecord[]>;
  readiness: { current: OwnRecord[]; snapshots: OwnRecord[] };
  academics: { record: AcademicRecordView | null };
}
export interface OwnDataCsvRow {
  section: string;
  record: string;
  field: string;
  value: string | number | boolean | Date | null;
}

export async function consumeOwnExportQuota(userId: string, db: Executor, now = new Date()) {
  const shifted = new Date(now.getTime() + 330 * 60_000);
  const start =
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - 330 * 60_000;
  const expiresAt = new Date(start + 86_400_000);
  const count = await createPostgresRateLimitStore(db).increment({
    key: hashRateLimitKey("own-export", userId),
    limit: 3,
    windowStart: new Date(start),
    expiresAt,
  });
  return {
    allowed: count !== null,
    remaining: count === null ? 0 : 3 - count,
    retryAfterSec: Math.max(1, Math.ceil((expiresAt.getTime() - now.getTime()) / 1000)),
  };
}

export async function getOwnDataExport(
  scope: Scope,
  db: Executor,
  now = new Date(),
): Promise<OwnDataExport> {
  assertValidScope(scope);
  if (scope.audience !== "self" || !scope.ownStudentId) throw new NotFoundError();
  const id = scope.ownStudentId;
  const [student] = await db
    .select()
    .from(schema.student)
    .where(
      and(eq(schema.student.id, id), campusCondition(schema.student.campusId, scope.campusIds)),
    );
  if (!student) throw new NotFoundError();
  const [profile] = await db
    .select()
    .from(schema.studentProfile)
    .where(eq(schema.studentProfile.studentId, id));
  const links = await db
    .select()
    .from(schema.externalAccount)
    .where(eq(schema.externalAccount.studentId, id));
  const items = await db.select().from(schema.workItem).where(eq(schema.workItem.studentId, id));
  const statuses = new Map(items.map((item) => [item.id, item.status]));
  const work: Record<string, OwnRecord[]> = {
    items: items.map((row) => ({
      ...project(row, "work_item", "self", { workStatus: row.status }),
    })),
  };
  const children = [
    ["projects", schema.project, "project"],
    ["achievements", schema.achievement, "achievement"],
    ["certificates", schema.certificate, "certificate"],
    ["hackathons", schema.hackathonEntry, "hackathon_entry"],
    ["openSource", schema.ossEvidence, "oss_evidence"],
  ] as const;
  for (const [key, table, entity] of children) {
    const rows = await db
      .select()
      .from(table)
      .where(
        inArray(
          table.workItemId,
          items.map((item) => item.id),
        ),
      );
    work[key] = rows.map((row) => ({
      ...project(row, entity, "self", { workStatus: statuses.get(row.workItemId) }),
    }));
  }
  const review = schema.workReview;
  const reviews = await db
    .select({
      id: review.id,
      workItemId: review.workItemId,
      itemVersion: review.itemVersion,
      decision: review.decision,
      mentorRating: review.mentorRating,
      liveLinkOk: review.liveLinkOk,
      realUsersConfirmed: review.realUsersConfirmed,
      certificateChecked: review.certificateChecked,
      studentReason: review.studentReason,
      decidedAt: review.decidedAt,
    })
    .from(review)
    .where(
      inArray(
        review.workItemId,
        items.map((item) => item.id),
      ),
    );
  work.reviews = reviews.map((row) => ({ ...project(row, "work_review", "self") }));
  const metrics: Record<string, OwnRecord[]> = {};
  const families = [
    ["coding", schema.codingMetricsCurrent, "coding_metrics_current"],
    ["codingHistory", schema.codingMetricsHistory, "coding_metrics_history"],
    ["openSource", schema.ossMetricsCurrent, "oss_metrics_current"],
    ["github", schema.githubActivityCurrent, "github_activity_current"],
    ["manualSubmissions", schema.manualStatSubmission, "manual_stat_submission"],
  ] as const;
  for (const [key, table, entity] of families) {
    const rows = await db.select().from(table).where(eq(table.studentId, id));
    metrics[key] = rows.map((row) => ({ ...project(row, entity satisfies EntityKey, "self") }));
  }
  const sync = await db
    .select()
    .from(schema.platformSyncState)
    .where(
      inArray(
        schema.platformSyncState.externalAccountId,
        links.map((link) => link.id),
      ),
    );
  metrics.sync = sync.map((row) => ({ ...project(row, "platform_sync_state", "self") }));
  const readiness = await db
    .select()
    .from(schema.readinessScoreCurrent)
    .where(eq(schema.readinessScoreCurrent.studentId, id));
  const snapshots = await db
    .select()
    .from(schema.readinessSnapshotRow)
    .where(eq(schema.readinessSnapshotRow.studentId, id));
  return {
    version: 1,
    generatedAt: formatIstIso(now),
    profile: {
      ...project(student, "student", "self"),
      ...(profile ? project(profile, "student_profile", "self") : {}),
    },
    links: links.map((row) => ({ ...project(row, "external_account", "self") })),
    work,
    metrics,
    readiness: {
      current: readiness.map((row) => ({ ...project(row, "readiness_score_current", "self") })),
      snapshots: snapshots.map((row) => ({ ...project(row, "readiness_snapshot_row", "self") })),
    },
    academics: {
      record: await getAcademicRecord(scope, id, db),
    },
  };
}

export function ownDataCsvRows(data: OwnDataExport): OwnDataCsvRow[] {
  const rows: OwnDataCsvRow[] = [];
  function visit(value: unknown, path: readonly string[]): void {
    if (value !== null && typeof value === "object" && !(value instanceof Date)) {
      const entries: readonly [string, unknown][] = Object.entries(value);
      if (!entries.length)
        rows.push({
          section: path[0] ?? "metadata",
          record: path.slice(1, -1).join("."),
          field: path.at(-1) ?? "value",
          value: Array.isArray(value) ? "[]" : "{}",
        });
      else for (const [key, entry] of entries) visit(entry, [...path, key]);
      return;
    }
    if (
      value !== null &&
      typeof value !== "string" &&
      typeof value !== "number" &&
      typeof value !== "boolean" &&
      !(value instanceof Date)
    )
      throw new Error("Unsupported own-data value.");
    rows.push({
      section: path[0] ?? "metadata",
      record: path.slice(1, -1).join("."),
      field: path.at(-1) ?? "value",
      value,
    });
  }
  visit(data, []);
  return rows;
}
