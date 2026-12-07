import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { getDb, schema, type Executor } from "@campus-msot/db";

import { can, ForbiddenError, NotFoundError, type Scope, type Viewer } from "../authz";
import { assertValidScope } from "../dal";
import { defineList, type ListQuery } from "../list";

export const SNAPSHOT_FILTERS = {
  snapshotId: z.uuid(),
  campusId: z.uuid(),
  batchId: z.uuid(),
  category: z.enum(["Ready", "Almost", "Needs Work"]),
};
export const SNAPSHOT_LIST = defineList({
  sortKeys: ["total", "student", "campus", "batch"] as const,
  defaultSort: { key: "total", dir: "desc" },
  filters: SNAPSHOT_FILTERS,
});
export type SnapshotListQuery = ListQuery<
  "total" | "student" | "campus" | "batch",
  typeof SNAPSHOT_FILTERS
>;

export function assertSnapshotHqScope(scope: Scope): void {
  assertValidScope(scope);
  if (scope.audience !== "super_admin")
    throw new ForbiddenError("HQ access required.", "role_forbidden");
}

export async function listSnapshots(scope: Scope, db: Executor = getDb()) {
  assertSnapshotHqScope(scope);
  return db
    .select({
      id: schema.readinessSnapshot.id,
      label: schema.readinessSnapshot.label,
      status: schema.readinessSnapshot.status,
      note: schema.readinessSnapshot.note,
      takenAt: schema.readinessSnapshot.takenAt,
      configVersionId: schema.readinessSnapshot.configVersionId,
      hiddenAt: schema.readinessSnapshot.hiddenAt,
    })
    .from(schema.readinessSnapshot)
    .orderBy(desc(schema.readinessSnapshot.createdAt));
}

export async function getSnapshotRows(
  scope: Scope,
  query: SnapshotListQuery,
  db: Executor = getDb(),
) {
  assertSnapshotHqScope(scope);
  const snapshotId = query.filters.snapshotId;
  if (!snapshotId) throw new NotFoundError("Select a snapshot.");
  const [snapshot] = await db
    .select()
    .from(schema.readinessSnapshot)
    .where(eq(schema.readinessSnapshot.id, snapshotId))
    .limit(1);
  if (!snapshot || snapshot.status !== "complete" || snapshot.hiddenAt)
    throw new NotFoundError("Visible completed snapshot not found.");
  const conditions = [eq(schema.readinessSnapshotRow.snapshotId, snapshotId)];
  if (query.filters.campusId)
    conditions.push(eq(schema.readinessSnapshotRow.campusId, query.filters.campusId));
  if (query.filters.batchId)
    conditions.push(eq(schema.readinessSnapshotRow.batchId, query.filters.batchId));
  if (query.filters.category)
    conditions.push(eq(schema.readinessSnapshotRow.category, query.filters.category));
  const rows = await db
    .select({
      studentId: schema.readinessSnapshotRow.studentId,
      studentName: schema.student.fullName,
      campusId: schema.readinessSnapshotRow.campusId,
      campusName: schema.campus.name,
      batchId: schema.readinessSnapshotRow.batchId,
      batchLabel: schema.batch.label,
      sectionId: schema.readinessSnapshotRow.sectionId,
      total: schema.readinessSnapshotRow.total,
      academics: schema.readinessSnapshotRow.academics,
      dsa: schema.readinessSnapshotRow.dsa,
      projectsGithub: schema.readinessSnapshotRow.projectsGithub,
      openSource: schema.readinessSnapshotRow.openSource,
      hackathons: schema.readinessSnapshotRow.hackathons,
      category: schema.readinessSnapshotRow.category,
      batchRank: schema.readinessSnapshotRow.batchRank,
      batchSize: schema.readinessSnapshotRow.batchSize,
      campusRank: schema.readinessSnapshotRow.campusRank,
      campusSize: schema.readinessSnapshotRow.campusSize,
      msotRank: schema.readinessSnapshotRow.msotRank,
      msotSize: schema.readinessSnapshotRow.msotSize,
      msotYearRank: schema.readinessSnapshotRow.msotYearRank,
      configVersionId: schema.readinessSnapshotRow.configVersionId,
    })
    .from(schema.readinessSnapshotRow)
    .innerJoin(schema.student, eq(schema.student.id, schema.readinessSnapshotRow.studentId))
    .innerJoin(schema.campus, eq(schema.campus.id, schema.readinessSnapshotRow.campusId))
    .innerJoin(schema.batch, eq(schema.batch.id, schema.readinessSnapshotRow.batchId))
    .where(and(...conditions));
  const sort = query.sort;
  const sorted = [...rows].sort((a, b) => {
    const compare =
      sort.key === "total"
        ? Number(a.total) - Number(b.total)
        : sort.key === "student"
          ? a.studentName.localeCompare(b.studentName)
          : sort.key === "campus"
            ? a.campusName.localeCompare(b.campusName)
            : a.batchLabel.localeCompare(b.batchLabel);
    return (sort.dir === "asc" ? 1 : -1) * compare;
  });
  return sorted;
}

type SnapshotRow = Awaited<ReturnType<typeof getSnapshotRows>>[number];
export interface SnapshotMovement {
  readonly from: string;
  readonly to: string;
  readonly count: number;
}
export interface SnapshotGroupDelta {
  readonly id: string;
  readonly label: string;
  readonly count: number;
  readonly averageDelta: number;
  readonly movements: readonly SnapshotMovement[];
}

function movementCounts(
  pairs: readonly { before: SnapshotRow; after: SnapshotRow }[],
): readonly SnapshotMovement[] {
  const counts = new Map<string, number>();
  for (const pair of pairs) {
    const key = `${pair.before.category}\0${pair.after.category}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].map(([key, count]) => {
    const [from, to] = key.split("\0");
    return { from: from ?? "", to: to ?? "", count };
  });
}

function groupDeltas(
  pairs: readonly { before: SnapshotRow; after: SnapshotRow }[],
  key: "campus" | "batch",
): readonly SnapshotGroupDelta[] {
  const groups = new Map<
    string,
    {
      label: string;
      count: number;
      sum: number;
      pairs: { before: SnapshotRow; after: SnapshotRow }[];
    }
  >();
  for (const pair of pairs) {
    const id = key === "campus" ? pair.after.campusId : pair.after.batchId;
    const label =
      key === "campus"
        ? pair.after.campusName
        : `${pair.after.campusName} · ${pair.after.batchLabel}`;
    const group = groups.get(id) ?? { label, count: 0, sum: 0, pairs: [] };
    group.count++;
    group.sum += Number(pair.after.total) - Number(pair.before.total);
    group.pairs.push(pair);
    groups.set(id, group);
  }
  return [...groups]
    .map(([id, value]) => ({
      id,
      label: value.label,
      count: value.count,
      averageDelta: Math.round((value.sum / value.count) * 10) / 10,
      movements: movementCounts(value.pairs),
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export async function compareSnapshots(
  scope: Scope,
  beforeId: string,
  afterId: string,
  db: Executor = getDb(),
) {
  assertSnapshotHqScope(scope);
  if (beforeId === afterId) throw new NotFoundError("Select two different snapshots.");
  const snapshots = await listSnapshots(scope, db);
  const before = snapshots.find((item) => item.id === beforeId);
  const after = snapshots.find((item) => item.id === afterId);
  if (
    !before ||
    !after ||
    before.status !== "complete" ||
    after.status !== "complete" ||
    before.hiddenAt ||
    after.hiddenAt
  )
    throw new NotFoundError("Visible completed snapshots not found.");
  const beforeRows = await getSnapshotRows(
    scope,
    { ...SNAPSHOT_LIST.defaults(), filters: { snapshotId: beforeId } },
    db,
  );
  const afterRows = await getSnapshotRows(
    scope,
    { ...SNAPSHOT_LIST.defaults(), filters: { snapshotId: afterId } },
    db,
  );
  const old = new Map(beforeRows.map((row) => [row.studentId, row]));
  const pairs = afterRows.flatMap((row) => {
    const prior = old.get(row.studentId);
    return prior ? [{ before: prior, after: row }] : [];
  });
  return {
    before,
    after,
    movements: movementCounts(pairs),
    matchedStudents: pairs.length,
    scoringRulesChanged: before.configVersionId !== after.configVersionId,
    campuses: groupDeltas(pairs, "campus"),
    batches: groupDeltas(pairs, "batch"),
  };
}

export interface StudentSnapshotPoint {
  readonly label: string;
  readonly takenAt: Date;
  readonly total: number;
  readonly batchRank: number | null;
  readonly batchSize: number | null;
  readonly areaScores: Readonly<
    Record<"academics" | "dsa" | "projectsGithub" | "openSource" | "hackathons", number>
  >;
  readonly deltaFromPrevious: number | null;
  readonly scoringRulesChanged: boolean;
}
export interface StudentSnapshotHistory {
  readonly timeline: readonly StudentSnapshotPoint[];
  readonly currentDelta: number | null;
  readonly scoringRulesChanged: boolean;
}

export async function getOwnStudentSnapshotHistory(
  viewer: Viewer,
  scope: Scope,
  db: Executor = getDb(),
): Promise<StudentSnapshotHistory> {
  assertValidScope(scope);
  const studentId = scope.ownStudentId;
  if (scope.audience !== "self" || !studentId) throw new NotFoundError();
  const decision = can(viewer, "readiness:read", { studentId });
  if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
  const rows = await db
    .select({
      label: schema.readinessSnapshot.label,
      takenAt: schema.readinessSnapshot.takenAt,
      configVersionId: schema.readinessSnapshot.configVersionId,
      total: schema.readinessSnapshotRow.total,
      batchRank: schema.readinessSnapshotRow.batchRank,
      batchSize: schema.readinessSnapshotRow.batchSize,
      academics: schema.readinessSnapshotRow.academics,
      dsa: schema.readinessSnapshotRow.dsa,
      projectsGithub: schema.readinessSnapshotRow.projectsGithub,
      openSource: schema.readinessSnapshotRow.openSource,
      hackathons: schema.readinessSnapshotRow.hackathons,
    })
    .from(schema.readinessSnapshotRow)
    .innerJoin(
      schema.readinessSnapshot,
      eq(schema.readinessSnapshot.id, schema.readinessSnapshotRow.snapshotId),
    )
    .where(
      and(
        eq(schema.readinessSnapshotRow.studentId, studentId),
        eq(schema.readinessSnapshot.status, "complete"),
        isNull(schema.readinessSnapshot.hiddenAt),
      ),
    )
    .orderBy(desc(schema.readinessSnapshot.takenAt));
  const [current] = await db
    .select({
      total: schema.readinessScoreCurrent.total,
      configVersionId: schema.readinessScoreCurrent.configVersionId,
    })
    .from(schema.readinessScoreCurrent)
    .where(eq(schema.readinessScoreCurrent.studentId, studentId));
  const timeline = rows.map((row, index): StudentSnapshotPoint => {
    const previous = rows[index + 1];
    return {
      label: row.label,
      takenAt: row.takenAt ?? new Date(0),
      total: Number(row.total),
      batchRank: row.batchRank,
      batchSize: row.batchSize,
      areaScores: {
        academics: Number(row.academics),
        dsa: Number(row.dsa),
        projectsGithub: Number(row.projectsGithub),
        openSource: Number(row.openSource),
        hackathons: Number(row.hackathons),
      },
      deltaFromPrevious: previous ? Number(row.total) - Number(previous.total) : null,
      scoringRulesChanged: previous ? row.configVersionId !== previous.configVersionId : false,
    };
  });
  return {
    timeline,
    currentDelta: current && rows[0] ? Number(current.total) - Number(rows[0].total) : null,
    scoringRulesChanged: Boolean(
      current && rows[0] && current.configVersionId !== rows[0].configVersionId,
    ),
  };
}
