import { and, eq, inArray, isNull, lt } from "drizzle-orm";

import { campusCondition, schema, type Executor } from "@campus-msot/db";

import { NotFoundError, project, type Scope } from "../authz";
import { getSetting } from "../settings";
import { getWorkItem, reviewWorkAction, type WorkContent } from "../work";
import {
  assertReviewScope,
  registerQueueItemKind,
  type QueueControl,
  type QueueDetail,
  type QueueField,
  type QueueReview,
  type QueueRow,
  type VerificationFilters,
} from "./registry";

const labels: Readonly<Record<WorkContent["kind"], string>> = {
  project: "Project",
  achievement: "Achievement",
  certificate: "Certificate",
  hackathon: "Hackathon",
  oss_evidence: "Open source contribution",
  oss_program: "Open source program",
};
async function checkTargets(scope: Scope, filters: VerificationFilters, db: Executor) {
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
export async function listWorkForReview(
  scope: Scope,
  filters: VerificationFilters,
  db: Executor,
): Promise<QueueRow[]> {
  assertReviewScope(scope);
  await checkTargets(scope, filters, db);
  const status = filters.status ?? "pending";
  const rows = await db
    .select({ item: schema.workItem, student: schema.student, campusName: schema.campus.name })
    .from(schema.workItem)
    .innerJoin(schema.student, eq(schema.student.id, schema.workItem.studentId))
    .innerJoin(schema.campus, eq(schema.campus.id, schema.workItem.campusId))
    .leftJoin(
      schema.enrolment,
      and(eq(schema.enrolment.studentId, schema.student.id), eq(schema.enrolment.isActive, true)),
    )
    .where(
      and(
        campusCondition(schema.workItem.campusId, scope.campusIds),
        isNull(schema.workItem.deletedAt),
        isNull(schema.workItem.archivedAt),
        filters.kind ? eq(schema.workItem.kind, filters.kind as WorkContent["kind"]) : undefined,
        filters.campusId ? eq(schema.workItem.campusId, filters.campusId) : undefined,
        filters.batch ? eq(schema.enrolment.batchId, filters.batch) : undefined,
        filters.section ? eq(schema.enrolment.sectionId, filters.section) : undefined,
        filters.student ? eq(schema.workItem.studentId, filters.student) : undefined,
        status === "all"
          ? undefined
          : status === "pending"
            ? inArray(schema.workItem.status, ["pending", "correction_pending"])
            : eq(schema.workItem.status, status),
        filters.olderThan === undefined
          ? undefined
          : lt(schema.workItem.submittedAt, new Date(Date.now() - filters.olderThan * 86400000)),
      ),
    )
    .orderBy(schema.workItem.submittedAt, schema.workItem.id);
  const hqAudiences = await getSetting(db, "privacy.fieldAudience");
  return rows.map(({ item, student, campusName }) => {
    const visible = project(
      item,
      "work_item",
      item.studentId === scope.ownStudentId ? "self" : scope.audience,
      { workStatus: item.status, hqAudiences },
    );
    const person = project(student, "student", scope.audience, { hqAudiences });
    if (
      !visible.id ||
      !visible.kind ||
      !visible.title ||
      !visible.status ||
      !visible.version ||
      !visible.studentId ||
      !visible.campusId ||
      !person.fullName
    )
      throw new Error("Incomplete queue projection.");
    return {
      id: visible.id,
      kind: visible.kind,
      title: visible.title,
      status: visible.status,
      version: visible.version,
      studentId: visible.studentId,
      campusId: visible.campusId,
      studentName: person.fullName,
      campusName,
      submittedAt: visible.submittedAt ?? null,
    };
  });
}
async function workDetail(
  scope: Scope,
  id: string,
  kind: WorkContent["kind"],
  db: Executor,
): Promise<QueueDetail> {
  const view = await getWorkItem(scope, id, db);
  if (view.item.kind !== kind || !view.item.studentId) throw new NotFoundError();
  const otherItems = await listWorkForReview(
    scope,
    { student: view.item.studentId, status: "all" },
    db,
  );
  const item = otherItems.find((row) => row.id === id);
  if (!item) throw new NotFoundError();
  const history: QueueReview[] = [];
  const seen = new Set<string>();
  let current: string | null = id;
  const hqAudiences = await getSetting(db, "privacy.fieldAudience");
  while (current && !seen.has(current)) {
    seen.add(current);
    const [version] = await db
      .select()
      .from(schema.workItem)
      .where(
        and(
          eq(schema.workItem.id, current),
          eq(schema.workItem.studentId, item.studentId),
          campusCondition(schema.workItem.campusId, scope.campusIds),
        ),
      );
    if (!version) break;
    const reviews = await db
      .select({ review: schema.workReview, name: schema.user.name })
      .from(schema.workReview)
      .innerJoin(schema.user, eq(schema.user.id, schema.workReview.reviewerUserId))
      .where(eq(schema.workReview.workItemId, current));
    for (const { review, name } of reviews) {
      const visible = project(
        review,
        "work_review",
        scope.ownStudentId === item.studentId ? "self" : scope.audience,
        { workStatus: version.status, hqAudiences },
      );
      history.push({
        reviewer: visible.reviewerUserId ? name : "Reviewer",
        decidedAt: visible.decidedAt ?? null,
        version: visible.itemVersion ?? null,
        decision: visible.decision ?? "",
        reason: visible.studentReason ?? null,
        ...(visible.privateNote !== undefined ? { privateNote: visible.privateNote } : {}),
      });
    }
    current = version.supersedesId;
  }
  return {
    item,
    details: view.details,
    reviews: history.sort((a, b) => (b.decidedAt?.getTime() ?? 0) - (a.decidedAt?.getTime() ?? 0)),
    otherItems: otherItems.filter((row) => row.id !== id),
  };
}
function renderWork(detail: QueueDetail): QueueField[] {
  return Object.entries(detail.details)
    .filter(([key, value]) => value != null && !["workItemId", "ghPullRequestId"].includes(key))
    .map(([key, value]) => ({
      label:
        key === "projectWorkItemId"
          ? "Related project"
          : key.replace(/([A-Z])/g, " $1").replace(/^./, (letter) => letter.toUpperCase()),
      text:
        key === "projectWorkItemId"
          ? (detail.otherItems.find((item) => item.id === value)?.title ??
            "Related project is no longer available")
          : typeof value === "boolean"
            ? value
              ? "Yes"
              : "No"
            : typeof value === "string"
              ? value
              : JSON.stringify(value),
      ...(key.endsWith("Url") && typeof value === "string" ? { href: value } : {}),
    }));
}
function controls(detail: QueueDetail): QueueControl[] {
  switch (detail.item.kind) {
    case "project":
      return [
        { name: "mentorRating", label: "Mentor rating", type: "rating" },
        { name: "liveLinkOk", label: "Live link works", type: "checkbox" },
        { name: "realUsersConfirmed", label: "Real users confirmed", type: "checkbox" },
      ];
    case "certificate":
      return [{ name: "certificateChecked", label: "Verification URL checked", type: "checkbox" }];
    case "hackathon":
      return [
        {
          name: "level",
          label: "Confirmed level",
          type: "select",
          options: ["college", "state", "national", "international"],
          initial: String(detail.details.level),
        },
        {
          name: "result",
          label: "Confirmed result",
          type: "select",
          options: ["participant", "finalist", "winner"],
          initial: String(detail.details.result),
        },
      ];
    default:
      return [];
  }
}
for (const [kind, label] of Object.entries(labels)) {
  const key = kind as WorkContent["kind"];
  registerQueueItemKind({
    key,
    label,
    list: (scope, filters, db) => listWorkForReview(scope, { ...filters, kind: key }, db),
    detail: (scope, id, db) => workDetail(scope, id, key, db),
    render: renderWork,
    reviewControls: controls,
    decisionHandler: reviewWorkAction,
  });
}
