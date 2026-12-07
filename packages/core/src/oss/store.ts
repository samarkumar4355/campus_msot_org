import { and, asc, desc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { z } from "zod";

import {
  campusCondition,
  getDb,
  schema,
  type Executor,
  type OssPolicyRules,
} from "@campus-msot/db";

import { ForbiddenError, NotFoundError, project, type EntityKey, type Scope } from "../authz";
import { auditedRead } from "../authz/read-audit";
import { assertValidScope } from "../dal/index";
import {
  getHqFieldAudiences,
  getMemberFieldOverrides,
  memberFieldVisible,
} from "../dal/profile-visibility";
import { enqueueStudentRecompute } from "../scoring/recompute";
import {
  classifyPr,
  countPrs,
  DEFAULT_OSS_POLICY,
  ossPolicySchema,
  type ClassificationContext,
  type ClassifierInput,
} from "./policy";

const {
  student,
  enrolment,
  externalAccount,
  ghPullRequest: pr,
  ghRepository: repo,
  ghOwner: owner,
  ossMetricsCurrent: metrics,
  ossPolicyVersion: policies,
  platformSyncState,
  githubActivityCurrent,
} = schema;

export async function activeOssPolicy(
  db: Executor = getDb(),
): Promise<{ readonly id: string; readonly rules: OssPolicyRules }> {
  const [active] = await db.select().from(policies).where(eq(policies.active, true)).limit(1);
  if (active) return { id: active.id, rules: ossPolicySchema.parse(active.rules) };
  const [created] = await db
    .insert(policies)
    .values({ rules: DEFAULT_OSS_POLICY, active: true })
    .onConflictDoNothing()
    .returning();
  if (created) return { id: created.id, rules: created.rules };
  const [winner] = await db.select().from(policies).where(eq(policies.active, true)).limit(1);
  if (!winner) throw new Error("OSS policy initialization failed");
  return { id: winner.id, rules: ossPolicySchema.parse(winner.rules) };
}
export async function scopedOssStudent(scope: Scope, studentId: string, db: Executor) {
  assertValidScope(scope);
  if (
    !["self", "members", "campus_admin_staff", "campus_admin_student", "super_admin"].includes(
      scope.audience,
    )
  )
    throw new ForbiddenError();
  const [row] = await db
    .select({
      student,
      batchId: enrolment.batchId,
      sectionId: enrolment.sectionId,
      enrolledAt: enrolment.startsOn,
    })
    .from(student)
    .innerJoin(enrolment, and(eq(enrolment.studentId, student.id), eq(enrolment.isActive, true)))
    .where(
      and(
        eq(student.id, studentId),
        eq(student.status, "active"),
        campusCondition(student.campusId, scope.campusIds),
        scope.batchIds ? inArray(enrolment.batchId, [...scope.batchIds]) : undefined,
        scope.audience === "self"
          ? eq(student.id, scope.ownStudentId ?? "00000000-0000-0000-0000-000000000000")
          : undefined,
      ),
    )
    .limit(1);
  if (!row) throw new NotFoundError();
  return row;
}
export async function rawStudentPrs(db: Executor, studentId: string) {
  return db
    .select({ pr, repo, owner })
    .from(pr)
    .innerJoin(repo, eq(repo.id, pr.repositoryId))
    .innerJoin(owner, eq(owner.id, repo.ownerId))
    .innerJoin(
      externalAccount,
      and(eq(externalAccount.id, pr.externalAccountId), eq(externalAccount.active, true)),
    )
    .where(eq(pr.studentId, studentId))
    .orderBy(desc(pr.ghCreatedAt), asc(pr.githubId));
}
export type StoredPrView = Awaited<ReturnType<typeof rawStudentPrs>>[number];
export function classifierInput(row: StoredPrView): ClassifierInput {
  return {
    githubId: row.pr.githubId,
    authorGithubId: row.pr.authorGithubId,
    authorLogin: row.pr.authorLogin,
    authorIsBot: row.pr.authorIsBot,
    ownerLogin: row.owner.login,
    ownerGithubId: row.owner.githubId,
    repositoryId: row.repo.githubId,
    ownerType: row.owner.type,
    isPrivate: row.repo.isPrivate,
    labels: row.pr.labels,
    createdAt: row.pr.ghCreatedAt,
    state: row.pr.state,
    mergedAt: row.pr.mergedAt,
    adminReason: row.pr.adminReason,
  };
}
export async function recomputeOssMetrics(
  db: Executor,
  studentId: string,
  now: Date = new Date(),
): Promise<void> {
  await db.select({ id: student.id }).from(student).where(eq(student.id, studentId)).for("update");
  const [account] = await db
    .select()
    .from(externalAccount)
    .where(
      and(
        eq(externalAccount.studentId, studentId),
        eq(externalAccount.platform, "github"),
        eq(externalAccount.active, true),
      ),
    )
    .limit(1);
  if (!account) {
    await db.delete(metrics).where(eq(metrics.studentId, studentId));
    await enqueueStudentRecompute(studentId, db);
    return;
  }
  const [sync] = await db
    .select()
    .from(platformSyncState)
    .where(eq(platformSyncState.externalAccountId, account.id))
    .limit(1);
  if (!sync?.lastSuccessAt) return;
  const rows = await rawStudentPrs(db, studentId);
  const [enrolled] = await db
    .select()
    .from(enrolment)
    .where(and(eq(enrolment.studentId, studentId), eq(enrolment.isActive, true)))
    .limit(1);
  const others = await db
    .select({ id: externalAccount.platformUserId })
    .from(externalAccount)
    .where(
      and(
        eq(externalAccount.platform, "github"),
        eq(externalAccount.active, true),
        ne(externalAccount.studentId, studentId),
        isNotNull(externalAccount.platformUserId),
      ),
    );
  const context: ClassificationContext = {
    verifiedGithubId: account.ownershipVerifiedAt ? account.platformUserId : null,
    login: account.handle,
    enrolledAt: enrolled ? new Date(`${enrolled.startsOn}T00:00:00Z`) : null,
    otherStudentGithubIds: new Set(others.flatMap((row) => (row.id ? [row.id] : []))),
  };
  const policy = await activeOssPolicy(db);
  for (const row of rows) {
    const classified = classifyPr(classifierInput(row), context, policy.rules);
    await db
      .update(pr)
      .set({ qualifying: classified.qualifying, disqualifyReason: classified.disqualifyReason })
      .where(eq(pr.id, row.pr.id));
  }
  await db
    .insert(metrics)
    .values({ studentId, ...countPrs(rows.map(classifierInput), context, policy.rules), asOf: now })
    .onConflictDoUpdate({
      target: metrics.studentId,
      set: { ...countPrs(rows.map(classifierInput), context, policy.rules), asOf: now },
    });
  await enqueueStudentRecompute(studentId, db);
}
export async function clearGithubCurrent(db: Executor, studentId: string): Promise<void> {
  await db.delete(metrics).where(eq(metrics.studentId, studentId));
  await db.delete(githubActivityCurrent).where(eq(githubActivityCurrent.studentId, studentId));
  await enqueueStudentRecompute(studentId, db);
}
export const ossFilters = {
  contributing: z.enum(["true", "false"]).optional(),
  campusId: z.uuid().optional(),
  batchId: z.uuid().optional(),
  sectionId: z.uuid().optional(),
  organisation: z.string().max(100).optional(),
  repository: z.string().max(250).optional(),
  hasMerged: z.enum(["true", "false"]).optional(),
  metric: z.enum(["merged", "total", "open", "closed"]).optional(),
};
export const ossFilterSchema = z.strictObject(ossFilters);
export type OssFilters = z.output<typeof ossFilterSchema>;
export interface OssLeaderboardRow {
  readonly studentId: string;
  readonly profileSlug: string | null;
  readonly name: string;
  readonly handle: string;
  readonly campusId: string;
  readonly batchId: string;
  readonly sectionId: string | null;
  readonly ownershipVerified: boolean;
  readonly total: number | null;
  readonly open: number | null;
  readonly merged: number | null;
  readonly closed: number | null;
  readonly reposCount: number | null;
  readonly orgsCount: number | null;
  readonly lastPrAt: Date | null;
  readonly asOf: Date | null;
  readonly rank: number | null;
  readonly own: boolean;
}
export async function listOssLeaderboard(
  scope: Scope,
  raw: OssFilters = {},
  db: Executor = getDb(),
): Promise<OssLeaderboardRow[]> {
  assertValidScope(scope);
  if (scope.audience === "anonymous" || scope.audience === "self") throw new ForbiddenError();
  const filters = ossFilterSchema.parse(raw);
  if (filters.campusId && scope.campusIds !== "all" && !scope.campusIds.includes(filters.campusId))
    throw new ForbiddenError();
  if (filters.batchId && scope.batchIds && !scope.batchIds.includes(filters.batchId))
    throw new ForbiddenError();
  const hqAudiences = scope.audience === "members" ? await getHqFieldAudiences(db) : {};
  const visibleFilter = (entity: EntityKey, key: string) =>
    scope.audience === "members" ? memberFieldVisible(entity, key, hqAudiences) : sql`true`;
  const rows = await db
    .select({
      student,
      enrolment,
      account: externalAccount,
      metrics,
      profileSlug: schema.studentProfile.profileSlug,
    })
    .from(student)
    .innerJoin(enrolment, and(eq(enrolment.studentId, student.id), eq(enrolment.isActive, true)))
    .leftJoin(schema.studentProfile, eq(schema.studentProfile.studentId, student.id))
    .leftJoin(
      externalAccount,
      and(
        eq(externalAccount.studentId, student.id),
        eq(externalAccount.platform, "github"),
        eq(externalAccount.active, true),
      ),
    )
    .leftJoin(metrics, eq(metrics.studentId, student.id))
    .where(
      and(
        eq(student.status, "active"),
        filters.contributing === "true"
          ? and(
              visibleFilter("oss_metrics_current", "totalQualifying"),
              isNotNull(externalAccount.id),
              sql`${metrics.totalQualifying} > 0`,
            )
          : undefined,
        filters.contributing === "false"
          ? and(
              visibleFilter("oss_metrics_current", "totalQualifying"),
              eq(metrics.totalQualifying, 0),
            )
          : undefined,
        campusCondition(student.campusId, scope.campusIds),
        scope.batchIds ? inArray(enrolment.batchId, [...scope.batchIds]) : undefined,
        filters.campusId
          ? and(visibleFilter("student", "campusId"), eq(student.campusId, filters.campusId))
          : undefined,
        filters.batchId
          ? and(visibleFilter("enrolment", "batchId"), eq(enrolment.batchId, filters.batchId))
          : undefined,
        filters.sectionId
          ? and(visibleFilter("enrolment", "sectionId"), eq(enrolment.sectionId, filters.sectionId))
          : undefined,
        filters.hasMerged ? visibleFilter("oss_metrics_current", "merged") : undefined,
        filters.organisation ? visibleFilter("gh_owner", "login") : undefined,
        filters.repository ? visibleFilter("gh_repository", "fullName") : undefined,
        filters.hasMerged === "true"
          ? sql`${metrics.merged} > 0`
          : filters.hasMerged === "false"
            ? eq(metrics.merged, 0)
            : undefined,
        filters.organisation || filters.repository
          ? sql`exists (select 1 from gh_pull_request p join gh_repository r on r.id=p.repository_id join gh_owner o on o.id=r.owner_id join external_account a on a.id=p.external_account_id where p.student_id=${student.id} and p.qualifying and a.active and (${filters.organisation ?? null}::text is null or (o.type='Organization' and lower(o.login)=lower(${filters.organisation ?? null}))) and (${filters.repository ?? null}::text is null or lower(r.full_name)=lower(${filters.repository ?? null})))`
          : undefined,
      ),
    );
  const metric = filters.metric ?? "merged";
  const memberVisibility =
    scope.audience === "members"
      ? await getMemberFieldOverrides(
          rows.map((row) => row.student.id),
          db,
        )
      : null;
  const result = rows
    .map(({ student: s, enrolment: e, account: a, metrics: m, profileSlug }): OssLeaderboardRow => {
      const visibility = memberVisibility?.get(s.id);
      const ps = memberVisibility ? project(s, "student", "members", visibility) : s;
      const pe = memberVisibility ? project(e, "enrolment", "members", visibility) : e;
      const pa = memberVisibility && a ? project(a, "external_account", "members", visibility) : a;
      const pm =
        memberVisibility && m ? project(m, "oss_metrics_current", "members", visibility) : m;
      const pp = memberVisibility
        ? project({ profileSlug }, "student_profile", "members", visibility)
        : { profileSlug };
      return {
        studentId: ps.id ?? "",
        profileSlug: pp.profileSlug ?? null,
        name: ps.fullName ?? "Student",
        handle: pa?.handle ?? "",
        campusId: ps.campusId ?? "",
        batchId: pe.batchId ?? "",
        sectionId: pe.sectionId ?? null,
        ownershipVerified: pa?.ownershipVerifiedAt != null,
        total: pm?.totalQualifying ?? null,
        open: pm?.open ?? null,
        merged: pm?.merged ?? null,
        closed: pm?.closedUnmerged ?? null,
        reposCount: pm?.reposCount ?? null,
        orgsCount: pm?.orgsCount ?? null,
        lastPrAt: pm?.lastPrAt ?? null,
        asOf: pm?.asOf ?? null,
        rank: null,
        own: s.id === scope.ownStudentId,
      };
    })
    .sort(
      (a, b) => (b[metric] ?? -1) - (a[metric] ?? -1) || a.studentId.localeCompare(b.studentId),
    );
  let previous: number | null = null;
  let rank = 0;
  return result.map((row, index) => {
    const score = row[metric];
    if (score !== null && score !== previous) rank = index + 1;
    previous = score;
    return { ...row, rank: score === null ? null : rank };
  });
}
export async function getOssDetail(scope: Scope, studentId: string, db: Executor = getDb()) {
  return auditedRead(scope, studentId, db, async () => {
    const subject = await scopedOssStudent(scope, studentId, db);
    if (scope.audience === "members" && scope.ownStudentId !== studentId) throw new NotFoundError();
    const [account] = await db
      .select()
      .from(externalAccount)
      .where(
        and(
          eq(externalAccount.studentId, studentId),
          eq(externalAccount.platform, "github"),
          eq(externalAccount.active, true),
        ),
      )
      .limit(1);
    const [current] = await db
      .select()
      .from(metrics)
      .where(eq(metrics.studentId, studentId))
      .limit(1);
    const [activity] = await db
      .select()
      .from(githubActivityCurrent)
      .where(eq(githubActivityCurrent.studentId, studentId))
      .limit(1);
    const [sync] = account
      ? await db
          .select()
          .from(platformSyncState)
          .where(eq(platformSyncState.externalAccountId, account.id))
          .limit(1)
      : [];
    return {
      subject,
      account: account ?? null,
      metrics: current ?? null,
      activity: activity ?? null,
      sync: sync ?? null,
      prs: await rawStudentPrs(db, studentId),
    };
  });
}

export async function getOssFilterOptions(
  scope: Scope,
  filters: OssFilters,
  db: Executor = getDb(),
) {
  assertValidScope(scope);
  if (
    !["members", "campus_admin_staff", "campus_admin_student", "super_admin"].includes(
      scope.audience,
    )
  )
    throw new ForbiddenError();
  const { campus, batch, section } = schema;
  const campuses = await db
    .select({ id: campus.id, name: campus.name })
    .from(campus)
    .where(campusCondition(campus.id, scope.campusIds))
    .orderBy(asc(campus.name));
  const batches = await db
    .select({ id: batch.id, label: batch.label })
    .from(batch)
    .where(
      and(
        campusCondition(batch.campusId, scope.campusIds),
        scope.batchIds ? inArray(batch.id, [...scope.batchIds]) : undefined,
        filters.campusId ? eq(batch.campusId, filters.campusId) : undefined,
      ),
    )
    .orderBy(asc(batch.label));
  const sections = await db
    .select({ id: section.id, code: section.code, batchLabel: batch.label })
    .from(section)
    .innerJoin(batch, eq(batch.id, section.batchId))
    .where(
      and(
        campusCondition(batch.campusId, scope.campusIds),
        scope.batchIds ? inArray(batch.id, [...scope.batchIds]) : undefined,
        filters.campusId ? eq(batch.campusId, filters.campusId) : undefined,
        filters.batchId ? eq(batch.id, filters.batchId) : undefined,
      ),
    )
    .orderBy(asc(batch.label), asc(section.code));
  return { campuses, batches, sections };
}
