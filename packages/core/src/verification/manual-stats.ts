import { and, eq, inArray, lt } from "drizzle-orm";

import { campusCondition, schema, type Executor } from "@campus-msot/db";

import { NotFoundError, type Scope } from "../authz";
import {
  manualStatPayloadSchema,
  reviewManualStatsAction,
  type ManualStatPayload,
} from "../manual-stats";
import {
  assertReviewScope,
  registerQueueItemKind,
  type QueueDetail,
  type QueueField,
  type QueueReview,
  type QueueRow,
  type VerificationFilters,
} from "./registry";

const KIND = "platform_stats";

function platformLabel(platform: ManualStatPayload["platform"]): string {
  if (platform === "leetcode") return "LeetCode";
  if (platform === "codechef") return "CodeChef";
  return "GFG";
}

async function validateFilters(
  scope: Scope,
  filters: VerificationFilters,
  db: Executor,
): Promise<void> {
  if (filters.campusId && scope.campusIds !== "all" && !scope.campusIds.includes(filters.campusId))
    throw new NotFoundError();
  const campusIds = filters.campusId ? ([filters.campusId] as const) : scope.campusIds;
  if (filters.student) {
    const [row] = await db
      .select({ id: schema.student.id })
      .from(schema.student)
      .where(
        and(
          eq(schema.student.id, filters.student),
          campusCondition(schema.student.campusId, campusIds),
        ),
      );
    if (!row) throw new NotFoundError();
  }
  if (filters.batch) {
    const [row] = await db
      .select({ id: schema.batch.id })
      .from(schema.batch)
      .where(
        and(eq(schema.batch.id, filters.batch), campusCondition(schema.batch.campusId, campusIds)),
      );
    if (!row) throw new NotFoundError();
  }
  if (filters.section) {
    const [row] = await db
      .select({ id: schema.section.id })
      .from(schema.section)
      .innerJoin(schema.batch, eq(schema.batch.id, schema.section.batchId))
      .where(
        and(
          eq(schema.section.id, filters.section),
          campusCondition(schema.batch.campusId, campusIds),
          filters.batch ? eq(schema.batch.id, filters.batch) : undefined,
        ),
      );
    if (!row) throw new NotFoundError();
  }
}

export async function listManualStatsForReview(
  scope: Scope,
  filters: VerificationFilters,
  db: Executor,
): Promise<QueueRow[]> {
  assertReviewScope(scope);
  await validateFilters(scope, filters, db);
  const status = filters.status ?? "pending";
  if (["draft", "correction_pending"].includes(status)) return [];
  const rows = await db
    .select({
      submission: schema.manualStatSubmission,
      student: schema.student,
      campusName: schema.campus.name,
    })
    .from(schema.manualStatSubmission)
    .innerJoin(schema.student, eq(schema.student.id, schema.manualStatSubmission.studentId))
    .innerJoin(schema.campus, eq(schema.campus.id, schema.student.campusId))
    .leftJoin(
      schema.enrolment,
      and(eq(schema.enrolment.studentId, schema.student.id), eq(schema.enrolment.isActive, true)),
    )
    .where(
      and(
        campusCondition(schema.student.campusId, scope.campusIds),
        filters.campusId ? eq(schema.student.campusId, filters.campusId) : undefined,
        filters.batch ? eq(schema.enrolment.batchId, filters.batch) : undefined,
        filters.section ? eq(schema.enrolment.sectionId, filters.section) : undefined,
        filters.student ? eq(schema.student.id, filters.student) : undefined,
        status === "all"
          ? undefined
          : inArray(schema.manualStatSubmission.status, [
              status as "pending" | "verified" | "rejected",
            ]),
        filters.olderThan === undefined
          ? undefined
          : lt(
              schema.manualStatSubmission.createdAt,
              new Date(Date.now() - filters.olderThan * 86_400_000),
            ),
      ),
    )
    .orderBy(schema.manualStatSubmission.createdAt, schema.manualStatSubmission.id);
  return rows.map(({ submission, student, campusName }) => {
    const payload = manualStatPayloadSchema.parse(submission.payload);
    return {
      id: submission.id,
      kind: KIND,
      title: `${platformLabel(payload.platform)} stats`,
      status: submission.status,
      version: 1,
      studentId: student.id,
      studentName: student.fullName,
      campusId: student.campusId,
      campusName,
      submittedAt: submission.createdAt,
    };
  });
}

async function detail(scope: Scope, id: string, db: Executor): Promise<QueueDetail> {
  assertReviewScope(scope);
  const [row] = await db
    .select({
      submission: schema.manualStatSubmission,
      student: schema.student,
      campusName: schema.campus.name,
      reviewerName: schema.user.name,
    })
    .from(schema.manualStatSubmission)
    .innerJoin(schema.student, eq(schema.student.id, schema.manualStatSubmission.studentId))
    .innerJoin(schema.campus, eq(schema.campus.id, schema.student.campusId))
    .leftJoin(schema.user, eq(schema.user.id, schema.manualStatSubmission.reviewedBy))
    .where(
      and(
        eq(schema.manualStatSubmission.id, id),
        campusCondition(schema.student.campusId, scope.campusIds),
      ),
    );
  if (!row) throw new NotFoundError();
  const payload = manualStatPayloadSchema.parse(row.submission.payload);
  const item: QueueRow = {
    id: row.submission.id,
    kind: KIND,
    title: `${platformLabel(payload.platform)} stats`,
    status: row.submission.status,
    version: 1,
    studentId: row.student.id,
    studentName: row.student.fullName,
    campusId: row.student.campusId,
    campusName: row.campusName,
    submittedAt: row.submission.createdAt,
  };
  const reviews: QueueReview[] = row.submission.reviewedAt
    ? [
        {
          reviewer: row.reviewerName ?? "Reviewer",
          decidedAt: row.submission.reviewedAt,
          version: 1,
          decision: row.submission.status,
          reason: row.submission.reason,
        },
      ]
    : [];
  const otherItems = (
    await listManualStatsForReview(scope, { student: row.student.id, status: "all" }, db)
  ).filter((candidate) => candidate.id !== id);
  return {
    item,
    details: { ...payload, evidenceUrl: row.submission.evidenceUrl },
    reviews,
    otherItems,
  };
}

function render(detailValue: QueueDetail): QueueField[] {
  return Object.entries(detailValue.details).map(([key, value]) => ({
    label:
      key === "evidenceUrl"
        ? "Public profile"
        : key.replace(/([A-Z])/g, " $1").replace(/^./, (letter) => letter.toUpperCase()),
    text: String(value),
    ...(key === "evidenceUrl" && typeof value === "string" ? { href: value } : {}),
  }));
}

registerQueueItemKind({
  key: KIND,
  label: "Platform stats",
  list: listManualStatsForReview,
  detail,
  render,
  reviewControls: () => [],
  decisionHandler: reviewManualStatsAction,
});
