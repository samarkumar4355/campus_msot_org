import { and, eq, isNotNull, isNull, ne, sql } from "drizzle-orm";

import { getDb, schema, type Executor } from "@campus-msot/db";

import { NotFoundError } from "../authz";
import { scoringAsOfDate } from "./as-of";
import { computeReadiness } from "./engine";

import type { ScoringConfig } from "./config";
import type { HackathonInput, ProjectInput, ScoringInputs, SourceState } from "./types";

const ratingPlatforms = ["leetcode", "codeforces", "codechef"] as const;
export async function loadScoringInputs(
  studentId: string,
  asOf: string,
  config: ScoringConfig,
  db: Executor = getDb(),
): Promise<ScoringInputs> {
  const [student] = await db
    .select({ year: sql<number>`coalesce(${schema.batchSessionYear.yearOfStudy}, 0)` })
    .from(schema.student)
    .innerJoin(
      schema.enrolment,
      and(eq(schema.enrolment.studentId, schema.student.id), eq(schema.enrolment.isActive, true)),
    )
    .leftJoin(schema.academicSession, eq(schema.academicSession.isCurrent, true))
    .leftJoin(
      schema.batchSessionYear,
      and(
        eq(schema.batchSessionYear.batchId, schema.enrolment.batchId),
        eq(schema.batchSessionYear.sessionId, schema.academicSession.id),
      ),
    )
    .where(and(eq(schema.student.id, studentId), eq(schema.student.status, "active")))
    .limit(1);
  if (!student) throw new NotFoundError("Active student not found.");
  const id = studentId;
  const [semesters, accounts, metrics, activity, work, externalPrs, products] = await Promise.all([
    db
      .select({ sgpa: schema.semesterResult.sgpa })
      .from(schema.semesterResult)
      .where(eq(schema.semesterResult.studentId, id))
      .orderBy(schema.semesterResult.semesterNo),
    db
      .select({
        platform: schema.externalAccount.platform,
        state: schema.platformSyncState.status,
        verified: schema.externalAccount.ownershipVerifiedAt,
        accountId: schema.externalAccount.id,
      })
      .from(schema.externalAccount)
      .leftJoin(
        schema.platformSyncState,
        eq(schema.platformSyncState.externalAccountId, schema.externalAccount.id),
      )
      .where(
        and(eq(schema.externalAccount.studentId, id), eq(schema.externalAccount.active, true)),
      ),
    db
      .select()
      .from(schema.codingMetricsCurrent)
      .where(eq(schema.codingMetricsCurrent.studentId, id)),
    db
      .select()
      .from(schema.githubActivityCurrent)
      .where(eq(schema.githubActivityCurrent.studentId, id))
      .limit(1),
    db
      .select({
        item: schema.workItem,
        review: schema.workReview,
        project: schema.project,
        hackathon: schema.hackathonEntry,
        program: schema.ossProgram,
      })
      .from(schema.workItem)
      .leftJoin(
        schema.workReview,
        and(
          eq(schema.workReview.workItemId, schema.workItem.id),
          eq(schema.workReview.itemVersion, schema.workItem.version),
          eq(schema.workReview.decision, "verified"),
        ),
      )
      .leftJoin(schema.project, eq(schema.project.workItemId, schema.workItem.id))
      .leftJoin(schema.hackathonEntry, eq(schema.hackathonEntry.workItemId, schema.workItem.id))
      .leftJoin(schema.ossProgram, eq(schema.ossProgram.workItemId, schema.workItem.id))
      .where(and(eq(schema.workItem.studentId, id), eq(schema.workItem.status, "verified")))
      .orderBy(schema.workItem.id),
    db
      .select({ id: schema.ghPullRequest.id })
      .from(schema.ghPullRequest)
      .innerJoin(
        schema.externalAccount,
        and(
          eq(schema.externalAccount.id, schema.ghPullRequest.externalAccountId),
          eq(schema.externalAccount.studentId, id),
          eq(schema.externalAccount.platform, "github"),
          eq(schema.externalAccount.active, true),
          isNotNull(schema.externalAccount.ownershipVerifiedAt),
          eq(schema.ghPullRequest.authorGithubId, schema.externalAccount.platformUserId),
        ),
      )
      .innerJoin(schema.ghRepository, eq(schema.ghRepository.id, schema.ghPullRequest.repositoryId))
      .innerJoin(schema.ghOwner, eq(schema.ghOwner.id, schema.ghRepository.ownerId))
      .where(
        and(
          eq(schema.ghPullRequest.studentId, id),
          eq(schema.ghPullRequest.qualifying, true),
          eq(schema.ghPullRequest.state, "closed"),
          isNotNull(schema.ghPullRequest.mergedAt),
          isNull(schema.ghPullRequest.disqualifyReason),
          isNull(schema.ghPullRequest.disqualifiedBy),
          isNull(schema.ghPullRequest.adminReason),
          ne(schema.ghOwner.githubId, schema.externalAccount.platformUserId),
          sql`lower(${schema.ghOwner.login}) <> lower(${schema.externalAccount.handle})`,
        ),
      ),
    // Products count as projects too (hidden ones included; only deletion removes them).
    db
      .select({
        sourceWorkItemId: schema.product.sourceWorkItemId,
        liveUrl: schema.product.liveUrl,
        stage: schema.product.stage,
        reviews:
          sql<number>`(select count(*) from ${schema.productReview} where ${schema.productReview.productId} = ${schema.product.id} and ${schema.productReview.studentId} <> ${schema.product.ownerStudentId} and ${schema.productReview.deletedAt} is null)`.mapWith(
            Number,
          ),
      })
      .from(schema.product)
      .where(and(eq(schema.product.ownerStudentId, id), isNull(schema.product.deletedAt)))
      .orderBy(schema.product.id),
  ]);
  const accountState = (platform: string): SourceState => {
    const account = accounts.find((row) => row.platform === platform);
    if (!account) return "unlinked";
    if (platform === "github" && !account.verified) return "unlinked";
    if (platform === "github") {
      if (account.state === "ok") return "api_ok";
      if (account.state === "stale") return "api_stale";
      return "failed";
    }
    const value = metrics.find((row) => row.platform === platform);
    if (account.state === "manual_verified" && value?.source === "manual" && value.verifiedBy)
      return "manual_verified";
    if (account.state === "ok" && value?.source === "api") return "api_ok";
    if (account.state === "stale" && value?.source === "api") return "api_stale";
    if (account.state === "manual_pending") return "manual_pending";
    return "failed";
  };
  const metric = (platform: string) => metrics.find((row) => row.platform === platform);
  const leetcodeMetric = metric("leetcode");
  const gfgMetric = metric("gfg");
  const ratings: ScoringInputs["platformRatings"] = {};
  for (const platform of ratingPlatforms) {
    const row = metric(platform);
    if (row && row.rating !== null)
      ratings[platform] = {
        current: row.rating,
        max: row.maxRating ?? row.rating,
        state: accountState(platform),
      };
  }
  // No approval step: submitted (verified) work counts as soon as the student submits it.
  const verifiedWork = work.filter(
    (row) => row.item.archivedAt === null && row.item.deletedAt === null,
  );
  return {
    asOf,
    year: student.year,
    sgpas: semesters.map((row) => Number(row.sgpa)),
    leetcode: {
      easy: leetcodeMetric?.solvedEasy ?? 0,
      medium: leetcodeMetric?.solvedMedium ?? 0,
      hard: leetcodeMetric?.solvedHard ?? 0,
      state:
        leetcodeMetric?.solvedEasy == null ||
        leetcodeMetric.solvedMedium === null ||
        leetcodeMetric.solvedHard === null
          ? "failed"
          : accountState("leetcode"),
    },
    gfg: {
      solved: gfgMetric?.solvedTotal ?? 0,
      state: gfgMetric?.solvedTotal == null ? "failed" : accountState("gfg"),
    },
    platformRatings: ratings,
    // Projects score on what the student submits: a live link and evidence of real users. A
    // legacy mentor review, where one exists, still supplies its rating and checks.
    projects: withProducts(
      verifiedWork
        .filter((row) => row.item.kind === "project" && row.project !== null)
        .map((row) => ({
          workItemId: row.item.id,
          input: {
            mentorRating: row.review?.mentorRating ?? 0,
            liveLinkOk: row.review?.liveLinkOk ?? row.project!.liveUrl.length > 0,
            realUsersConfirmed:
              row.review?.realUsersConfirmed ??
              (row.project!.hasRealUsers && Boolean(row.project!.realUsersEvidence?.trim())),
          },
        })),
      products,
      config,
    ),
    github: {
      state: activity[0]?.contributions365d == null ? "failed" : accountState("github"),
    },
    contributions365d: activity[0]?.contributions365d ?? 0,
    mergedExternalVerified: externalPrs.length,
    verifiedOssPrograms: verifiedWork
      .filter((row) => row.item.kind === "oss_program" && row.program !== null)
      .map((row) => row.program!.program),
    verifiedHackathons: verifiedWork
      .filter((row) => row.item.kind === "hackathon" && row.hackathon !== null)
      .map((row): HackathonInput => ({
        level: row.hackathon!.level,
        result: row.hackathon!.result,
      })),
  };
}

export interface ConfigPreview {
  sampleSize: number;
  distribution: Record<string, number>;
  movements: Record<string, number>;
}
export async function previewScoringConfig(
  config: ScoringConfig,
  active: ScoringConfig,
  limit: number,
  db: Executor = getDb(),
): Promise<ConfigPreview> {
  const students = await db
    .select({
      id: schema.student.id,
      batchId: schema.enrolment.batchId,
      year: sql<number>`coalesce(${schema.batchSessionYear.yearOfStudy}, 0)`,
    })
    .from(schema.student)
    .innerJoin(
      schema.enrolment,
      and(eq(schema.enrolment.studentId, schema.student.id), eq(schema.enrolment.isActive, true)),
    )
    .leftJoin(schema.academicSession, eq(schema.academicSession.isCurrent, true))
    .leftJoin(
      schema.batchSessionYear,
      and(
        eq(schema.batchSessionYear.batchId, schema.enrolment.batchId),
        eq(schema.batchSessionYear.sessionId, schema.academicSession.id),
      ),
    )
    .where(eq(schema.student.status, "active"))
    .orderBy(schema.student.id)
    .limit(limit);
  const distribution: Record<string, number> = { Ready: 0, Almost: 0, "Needs Work": 0 };
  const movements: Record<string, number> = {};
  const asOf = scoringAsOfDate(new Date());
  for (const student of students) {
    const values = await loadScoringInputs(student.id, asOf, config, db);
    const from = computeReadiness(values, active).category;
    const to = computeReadiness(values, config).category;
    distribution[to] = (distribution[to] ?? 0) + 1;
    const key = `${from} → ${to}`;
    movements[key] = (movements[key] ?? 0) + 1;
  }
  return { sampleSize: students.length, distribution, movements };
}

/** A launched product with this many reviews from other students counts as having real users. */
export const PRODUCT_REAL_USERS_REVIEWS = 3;

/**
 * Add products to the project pool. A product published from a project counts once: the better of
 * the two entries replaces the project.
 */
function withProducts(
  projects: readonly { readonly workItemId: string; readonly input: ProjectInput }[],
  products: readonly {
    readonly sourceWorkItemId: string | null;
    readonly liveUrl: string | null;
    readonly stage: string;
    readonly reviews: number;
  }[],
  config: ScoringConfig,
): ProjectInput[] {
  const weights = config.projectsGithub.perProject;
  const points = (p: ProjectInput) =>
    weights.mentorRating * (p.mentorRating / config.projectsGithub.mentorRatingMax) +
    weights.liveLink * Number(p.liveLinkOk) +
    weights.realUsers * Number(p.realUsersConfirmed);
  const pool = new Map(projects.map((p) => [p.workItemId, p.input]));
  const extra: ProjectInput[] = [];
  for (const product of products) {
    const entry: ProjectInput = {
      mentorRating: 0,
      liveLinkOk: Boolean(product.liveUrl),
      realUsersConfirmed:
        product.stage === "launched" && product.reviews >= PRODUCT_REAL_USERS_REVIEWS,
    };
    const linked = product.sourceWorkItemId ? pool.get(product.sourceWorkItemId) : undefined;
    if (linked && product.sourceWorkItemId) {
      if (points(entry) > points(linked)) pool.set(product.sourceWorkItemId, entry);
    } else extra.push(entry);
  }
  return [...pool.values(), ...extra];
}
