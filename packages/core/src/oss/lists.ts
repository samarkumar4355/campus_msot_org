import { and, asc, desc, eq, inArray, isNull, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";

import { campusCondition, getDb, schema, type Executor } from "@campus-msot/db";

import { ForbiddenError, type Scope } from "../authz";
import { assertValidScope } from "../dal";
import { defineList } from "../list";
import { ossFilters } from "./store";

export const OSS_LEADERBOARD_LIST = defineList({
  sortKeys: ["rank"],
  defaultSort: { key: "rank", dir: "asc" },
  filters: ossFilters,
});
export const OSS_PR_FILTERS = {
  ...ossFilters,
  studentId: z.uuid().optional(),
  state: z.enum(["open", "merged", "closed"]).optional(),
};
export const OSS_PR_LIST = defineList({
  sortKeys: ["created"],
  defaultSort: { key: "created", dir: "desc" },
  filters: OSS_PR_FILTERS,
});
export async function listOssPrs(
  scope: Scope,
  filters: z.output<z.ZodObject<typeof OSS_PR_FILTERS>>,
  db: Executor = getDb(),
) {
  assertValidScope(scope);
  if (!["campus_admin_staff", "campus_admin_student", "super_admin"].includes(scope.audience))
    throw new ForbiddenError();
  if (filters.campusId && scope.campusIds !== "all" && !scope.campusIds.includes(filters.campusId))
    throw new ForbiddenError();
  const {
    ghPullRequest: pr,
    ghRepository: repo,
    ghOwner: owner,
    student,
    enrolment,
    externalAccount: account,
  } = schema;
  return db
    .select({
      pr,
      repo,
      owner,
      studentName: student.fullName,
      campusId: student.campusId,
      handle: account.handle,
    })
    .from(pr)
    .innerJoin(repo, eq(repo.id, pr.repositoryId))
    .innerJoin(owner, eq(owner.id, repo.ownerId))
    .innerJoin(student, eq(student.id, pr.studentId))
    .innerJoin(enrolment, and(eq(enrolment.studentId, student.id), eq(enrolment.isActive, true)))
    .innerJoin(account, and(eq(account.id, pr.externalAccountId), eq(account.active, true)))
    .leftJoin(schema.ossMetricsCurrent, eq(schema.ossMetricsCurrent.studentId, student.id))
    .where(
      and(
        campusCondition(student.campusId, scope.campusIds),
        eq(student.status, "active"),
        filters.contributing === "true"
          ? sql`${schema.ossMetricsCurrent.totalQualifying} > 0`
          : undefined,
        filters.contributing === "false"
          ? eq(schema.ossMetricsCurrent.totalQualifying, 0)
          : undefined,
        scope.batchIds ? inArray(enrolment.batchId, [...scope.batchIds]) : undefined,
        filters.studentId ? eq(student.id, filters.studentId) : undefined,
        filters.campusId ? eq(student.campusId, filters.campusId) : undefined,
        filters.batchId ? eq(enrolment.batchId, filters.batchId) : undefined,
        filters.sectionId ? eq(enrolment.sectionId, filters.sectionId) : undefined,
        filters.organisation
          ? and(
              eq(owner.type, "Organization"),
              sql`lower(${owner.login}) = lower(${filters.organisation})`,
            )
          : undefined,
        filters.repository
          ? sql`lower(${repo.fullName}) = lower(${filters.repository})`
          : undefined,
        filters.hasMerged === "true"
          ? sql`${schema.ossMetricsCurrent.merged} > 0`
          : filters.hasMerged === "false"
            ? eq(schema.ossMetricsCurrent.merged, 0)
            : undefined,
        filters.state === "open"
          ? eq(pr.state, "open")
          : filters.state === "merged"
            ? isNotNull(pr.mergedAt)
            : filters.state === "closed"
              ? and(eq(pr.state, "closed"), isNull(pr.mergedAt))
              : undefined,
      ),
    )
    .orderBy(desc(pr.ghCreatedAt), asc(pr.githubId));
}
