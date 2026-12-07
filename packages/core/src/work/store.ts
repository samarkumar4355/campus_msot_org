import { and, desc, eq, isNull } from "drizzle-orm";

import { campusCondition, getDb, schema, type Executor } from "@campus-msot/db";

import {
  NotFoundError,
  project,
  ValidationError,
  type EntityKey,
  type FieldOverrides,
  type Scope,
} from "../authz";
import { auditedRead } from "../authz/read-audit";
import { assertValidScope } from "../dal";
import { getSetting } from "../settings";
import { workContentSchema, type WorkContent } from "./input";

export type WorkItemRow = typeof schema.workItem.$inferSelect;
export type WorkReviewRow = typeof schema.workReview.$inferSelect;
export interface WorkItemView {
  readonly item: Partial<WorkItemRow>;
  readonly details: Readonly<Record<string, unknown>>;
  readonly reviews: readonly Partial<WorkReviewRow>[];
}

/** Own-work listing deliberately uses profile scope, even for student admins. */
export async function listOwnWork(scope: Scope, db: Executor = getDb()) {
  assertValidScope(scope);
  if (scope.audience !== "self" || !scope.ownStudentId) throw new NotFoundError();
  const items = await db
    .select()
    .from(schema.workItem)
    .where(
      and(
        eq(schema.workItem.studentId, scope.ownStudentId),
        campusCondition(schema.workItem.campusId, scope.campusIds),
        isNull(schema.workItem.deletedAt),
        isNull(schema.workItem.archivedAt),
      ),
    )
    .orderBy(desc(schema.workItem.updatedAt), schema.workItem.id);
  return items.map((item) => project(item, "work_item", "self", { workStatus: item.status }));
}
export const WORK_DETAIL_ENTITY: Readonly<Record<WorkContent["kind"], EntityKey>> = {
  project: "project",
  achievement: "achievement",
  certificate: "certificate",
  hackathon: "hackathon_entry",
  oss_evidence: "oss_evidence",
  oss_program: "oss_program",
};

export async function readContent(db: Executor, item: WorkItemRow): Promise<WorkContent> {
  const load = async () => {
    switch (item.kind) {
      case "project":
        return (
          await db.select().from(schema.project).where(eq(schema.project.workItemId, item.id))
        )[0];
      case "achievement":
        return (
          await db
            .select()
            .from(schema.achievement)
            .where(eq(schema.achievement.workItemId, item.id))
        )[0];
      case "certificate":
        return (
          await db
            .select()
            .from(schema.certificate)
            .where(eq(schema.certificate.workItemId, item.id))
        )[0];
      case "hackathon":
        return (
          await db
            .select()
            .from(schema.hackathonEntry)
            .where(eq(schema.hackathonEntry.workItemId, item.id))
        )[0];
      case "oss_evidence":
        return (
          await db
            .select()
            .from(schema.ossEvidence)
            .where(eq(schema.ossEvidence.workItemId, item.id))
        )[0];
      case "oss_program":
        return (
          await db.select().from(schema.ossProgram).where(eq(schema.ossProgram.workItemId, item.id))
        )[0];
    }
  };
  const row = await load();
  if (!row) throw new Error("Work item subtype is missing.");
  const { workItemId: _id, ...details } = row;
  return workContentSchema.parse({ kind: item.kind, title: item.title, details });
}

export async function writeContent(
  db: Executor,
  item: WorkItemRow,
  content: WorkContent,
): Promise<void> {
  if (item.kind !== content.kind) throw new ValidationError("A work item's kind cannot change.");
  if (content.kind === "hackathon" && content.details.projectWorkItemId) {
    const [linked] = await db
      .select()
      .from(schema.workItem)
      .where(
        and(
          eq(schema.workItem.id, content.details.projectWorkItemId),
          eq(schema.workItem.studentId, item.studentId),
          eq(schema.workItem.kind, "project"),
          isNull(schema.workItem.deletedAt),
          isNull(schema.workItem.archivedAt),
        ),
      );
    if (!linked) throw new NotFoundError("Linked project not found.");
  }
  if (content.kind === "oss_evidence" && content.details.ghPullRequestId) {
    const [linked] = await db
      .select({ id: schema.ghPullRequest.id })
      .from(schema.ghPullRequest)
      .where(
        and(
          eq(schema.ghPullRequest.id, content.details.ghPullRequestId),
          eq(schema.ghPullRequest.studentId, item.studentId),
        ),
      );
    if (!linked) throw new NotFoundError("Linked pull request not found.");
  }
  // Explicit nulls clear optional values on an edit as well as on initial insert.
  switch (content.kind) {
    case "project": {
      const d = {
        ...content.details,
        repoUrl: content.details.repoUrl ?? null,
        demoVideoUrl: content.details.demoVideoUrl ?? null,
        realUsersEvidence: content.details.realUsersEvidence ?? null,
        startedOn: content.details.startedOn ?? null,
        completedOn: content.details.completedOn ?? null,
      };
      await db
        .insert(schema.project)
        .values({ workItemId: item.id, ...d })
        .onConflictDoUpdate({ target: schema.project.workItemId, set: d });
      break;
    }
    case "achievement": {
      const d = { ...content.details, relatedUrl: content.details.relatedUrl ?? null };
      await db
        .insert(schema.achievement)
        .values({ workItemId: item.id, ...d })
        .onConflictDoUpdate({ target: schema.achievement.workItemId, set: d });
      break;
    }
    case "certificate": {
      const d = {
        ...content.details,
        grade: content.details.grade ?? null,
        credentialId: content.details.credentialId ?? null,
      };
      await db
        .insert(schema.certificate)
        .values({ workItemId: item.id, ...d })
        .onConflictDoUpdate({ target: schema.certificate.workItemId, set: d });
      break;
    }
    case "hackathon": {
      const d = {
        ...content.details,
        projectWorkItemId: content.details.projectWorkItemId ?? null,
      };
      await db
        .insert(schema.hackathonEntry)
        .values({ workItemId: item.id, ...d })
        .onConflictDoUpdate({ target: schema.hackathonEntry.workItemId, set: d });
      break;
    }
    case "oss_evidence": {
      const d = { ...content.details, ghPullRequestId: content.details.ghPullRequestId ?? null };
      await db
        .insert(schema.ossEvidence)
        .values({ workItemId: item.id, ...d })
        .onConflictDoUpdate({ target: schema.ossEvidence.workItemId, set: d });
      break;
    }
    case "oss_program":
      await db
        .insert(schema.ossProgram)
        .values({ workItemId: item.id, ...content.details })
        .onConflictDoUpdate({ target: schema.ossProgram.workItemId, set: content.details });
      break;
  }
}

export async function getWorkItem(
  scope: Scope,
  id: string,
  db: Executor = getDb(),
  overrides?: FieldOverrides,
): Promise<WorkItemView> {
  return auditedRead(scope, id, db, async () => {
    assertValidScope(scope);
    if (scope.audience === "anonymous") throw new NotFoundError();
    const [item] = await db
      .select()
      .from(schema.workItem)
      .where(
        and(
          eq(schema.workItem.id, id),
          campusCondition(schema.workItem.campusId, scope.campusIds),
          isNull(schema.workItem.deletedAt),
          isNull(schema.workItem.archivedAt),
        ),
      );
    if (!item) throw new NotFoundError();
    const own = item.studentId === scope.ownStudentId;
    if (
      (scope.audience === "self" && !own) ||
      (scope.audience === "members" && !own && item.status !== "verified")
    )
      throw new NotFoundError();
    const audience = own ? "self" : scope.audience;
    const hqAudiences = overrides?.hqAudiences ?? (await getSetting(db, "privacy.fieldAudience"));
    const visibility = { ...overrides, hqAudiences, workStatus: item.status };
    const content = await readContent(db, item);
    const reviews = await db
      .select()
      .from(schema.workReview)
      .where(eq(schema.workReview.workItemId, item.id))
      .orderBy(schema.workReview.decidedAt);
    return {
      item: project(item, "work_item", audience, visibility),
      details: project(content.details, WORK_DETAIL_ENTITY[item.kind], audience, visibility),
      reviews:
        audience === "members"
          ? []
          : reviews.map((review) => project(review, "work_review", audience, visibility)),
    };
  });
}
