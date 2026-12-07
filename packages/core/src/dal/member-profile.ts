/**
 * Member-facing student profile DAL (Prompt 20.4; plan.md §11.3, §4.5, §12.6, AC-PROF-04).
 *
 * Called identically by both `/app/students/[slug]` and its intercepting `(.)students/[slug]`
 * modal. Every field is projected strictly for the `members` audience using HQ settings and
 * student visibility opt-ins/narrowings — even when viewing one's own profile.
 */
import { and, desc, eq, inArray, isNull } from "drizzle-orm";

import { campusCondition, getDb, schema, type Executor } from "@campus-msot/db";
import {
  fetchGithubPublicProfile,
  type GithubPublicProfileResult,
} from "@campus-msot/integrations/github";

import {
  ForbiddenError,
  NotFoundError,
  project,
  type FieldAudienceCeiling,
  type FieldOverrides,
  type Scope,
} from "../authz";
import { auditedRead } from "../authz/read-audit";
import { CODING_DETAIL_PLATFORMS, type CodingDetailPlatform } from "./coding-detail";
import { assertValidScope } from "./index";
import { getHqFieldAudiences } from "./profile-visibility";

const {
  academicSession,
  achievement,
  batch,
  batchSessionYear,
  campus,
  certificate,
  codingMetricsCurrent,
  codingMetricsHistory,
  enrolment,
  externalAccount,
  fieldVisibilityOverride,
  ghOwner,
  ghPullRequest,
  ghRepository,
  githubActivityCurrent,
  hackathonEntry,
  ossMetricsCurrent,
  platformSyncState,
  project: projectTable,
  student,
  studentProfile,
  workItem,
} = schema;

export type MemberSyncState =
  | "not_linked"
  | "pending_first_sync"
  | "ok"
  | "stale"
  | "fetch_failed"
  | "not_found"
  | "private"
  | "not_available"
  | "manual_pending"
  | "manual_verified";

export interface MemberProfileLink {
  readonly platform: string;
  readonly label: string;
  readonly url: string;
}

export interface ActivityHeatmapDay {
  readonly date: string;
  readonly count: number;
}

export interface MemberCodingCard {
  readonly platform: CodingDetailPlatform;
  readonly handle: string | null;
  readonly profileUrl: string | null;
  readonly state: MemberSyncState;
  readonly rating: number | null;
  readonly maxRating: number | null;
  readonly rankTitle: string | null;
  readonly stars: number | null;
  readonly solvedTotal: number | null;
  readonly solvedEasy: number | null;
  readonly solvedMedium: number | null;
  readonly solvedHard: number | null;
  readonly contestsCount: number | null;
  readonly globalRank: number | null;
  readonly streakCurrent: number | null;
  readonly streakMax: number | null;
  readonly lastContestDelta: number | null;
  readonly problemPoints: number | null;
  readonly source: "api" | "manual" | null;
  readonly asOf: Date | null;
  readonly lastSuccessAt: Date | null;
  readonly history: readonly {
    readonly at: Date;
    readonly rating: number | null;
    readonly solvedTotal: number | null;
  }[];
  readonly activityHeatmap?: readonly ActivityHeatmapDay[] | null;
}

export interface MemberOpenSourceSummary {
  readonly handle: string | null;
  readonly profileUrl: string | null;
  readonly ownershipVerified: boolean;
  readonly state: MemberSyncState;
  readonly lastSuccessAt: Date | null;
  readonly metrics: {
    readonly totalQualifying: number;
    readonly open: number;
    readonly merged: number;
    readonly closedUnmerged: number;
    readonly reposCount: number;
    readonly orgsCount: number;
    readonly lastPrAt: Date | null;
    readonly asOf: Date;
  } | null;
  readonly activity: {
    readonly contributions365d: number;
    readonly restrictedContributions365d: number;
    readonly asOf: Date;
  } | null;
  readonly topOrganisations: readonly {
    readonly login: string;
    readonly htmlUrl: string;
    readonly count: number;
  }[];
  readonly topRepositories: readonly {
    readonly fullName: string;
    readonly htmlUrl: string;
    readonly count: number;
  }[];
  readonly publicProfile: GithubPublicProfileResult | null;
  readonly activityHeatmap?: readonly ActivityHeatmapDay[] | null;
}

export interface MemberProjectCard {
  readonly id: string;
  readonly title: string;
  readonly shortDesc: string | null;
  readonly longDesc: string | null;
  readonly category: string | null;
  readonly role: string | null;
  readonly techTags: readonly string[];
  readonly liveUrl: string | null;
  readonly repoUrl: string | null;
  readonly demoVideoUrl: string | null;
  readonly team: readonly { readonly name: string; readonly role: string }[];
  readonly startedOn: string | null;
  readonly completedOn: string | null;
  readonly verifiedAt: Date | null;
}

export interface MemberAchievementCard {
  readonly id: string;
  readonly title: string;
  readonly description: string | null;
  readonly issuer: string | null;
  readonly eventName: string | null;
  readonly achievedOn: string | null;
  readonly resultRank: string | null;
  readonly category: string | null;
  readonly proofUrl: string | null;
  readonly relatedUrl: string | null;
}

export interface MemberHackathonCard {
  readonly id: string;
  readonly title: string;
  readonly eventName: string | null;
  readonly organiser: string | null;
  readonly level: string | null;
  readonly result: string | null;
  readonly eventDate: string | null;
  readonly proofUrl: string | null;
}

export interface MemberCertificateCard {
  readonly id: string;
  readonly title: string;
  readonly issuer: string | null;
  readonly area: string | null;
  readonly grade: string | null;
  readonly issuedOn: string | null;
  readonly credentialId: string | null;
  readonly verificationUrl: string | null;
}

export interface StudentMemberProfile {
  readonly isOwn: boolean;
  readonly studentId: string | null;
  readonly profileSlug: string | null;
  readonly fullName: string | null;
  readonly campusLabel: string | null;
  readonly batchLabel: string | null;
  readonly yearOfStudy: number | null;
  readonly track: string | null;
  readonly about: {
    readonly bio: string | null;
    readonly skills: readonly string[];
    readonly interests: readonly string[];
  };
  readonly links: readonly MemberProfileLink[];
  readonly coding: readonly MemberCodingCard[];
  readonly openSource: MemberOpenSourceSummary;
  readonly projects: readonly MemberProjectCard[];
  readonly achievements: readonly MemberAchievementCard[];
  readonly hackathons: readonly MemberHackathonCard[];
  readonly certificates: readonly MemberCertificateCard[];
}

function mapStudentOverrideAudience(
  choice: "members" | "campus_admin" | "super_admin",
): FieldAudienceCeiling {
  return choice === "campus_admin" ? "campus_admin_student" : choice;
}

function assertMemberProfileScope(scope: Scope): void {
  assertValidScope(scope);
  if (scope.audience === "anonymous") {
    throw new ForbiddenError("Authentication is required.", "role_forbidden");
  }
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asDate(value: unknown): Date | null {
  return value instanceof Date ? value : null;
}

function numOrNull(value: unknown): number | null {
  return typeof value === "number" ? value : null;
}

/**
 * Load one active student's member-projected profile by `profile_slug`.
 * Enforces DS-3 (`scope.campusIds`), DS-4 (`student.status = 'active'`), `members` field projection,
 * and `work_item.status = 'verified'` (AC-PROF-04, AC-PROF-05).
 */
export async function getStudentMemberProfile(
  scope: Scope,
  rawSlug: string,
  db: Executor = getDb(),
): Promise<StudentMemberProfile> {
  return auditedRead(scope, rawSlug, db, async () => {
    assertMemberProfileScope(scope);
    const slug = rawSlug.trim().toLowerCase();
    if (!slug) throw new NotFoundError("Student profile not found.");

    const [subject] = await db
      .select({
        student: {
          id: student.id,
          campusId: student.campusId,
          fullName: student.fullName,
        },
        campus: {
          id: campus.id,
          slug: campus.slug,
          name: campus.name,
          displayLabel: campus.displayLabel,
        },
        profile: studentProfile,
        enrolment: {
          batchId: enrolment.batchId,
        },
        batch: {
          label: batch.label,
        },
      })
      .from(studentProfile)
      .innerJoin(student, eq(student.id, studentProfile.studentId))
      .innerJoin(campus, eq(campus.id, student.campusId))
      .leftJoin(enrolment, and(eq(enrolment.studentId, student.id), eq(enrolment.isActive, true)))
      .leftJoin(batch, eq(batch.id, enrolment.batchId))
      .where(
        and(
          eq(studentProfile.profileSlug, slug),
          eq(student.status, "active"),
          campusCondition(student.campusId, scope.campusIds),
        ),
      )
      .limit(1);

    if (!subject) throw new NotFoundError("Student profile not found.");

    const studentId = subject.student.id;
    const isOwn = scope.ownStudentId === studentId;

    const [
      hqAudiences,
      overrideRows,
      currentSessionYear,
      accountRows,
      codingMetricRows,
      ossMetricRows,
      githubActivityRows,
      qualifyingPrRows,
      verifiedWorkRows,
      codingHistoryRows,
    ] = await Promise.all([
      getHqFieldAudiences(db),
      db
        .select({
          fieldKey: fieldVisibilityOverride.fieldKey,
          audience: fieldVisibilityOverride.audience,
        })
        .from(fieldVisibilityOverride)
        .where(eq(fieldVisibilityOverride.studentId, studentId)),
      subject.enrolment?.batchId
        ? db
            .select({ yearOfStudy: batchSessionYear.yearOfStudy })
            .from(batchSessionYear)
            .innerJoin(academicSession, eq(academicSession.id, batchSessionYear.sessionId))
            .where(
              and(
                eq(batchSessionYear.batchId, subject.enrolment.batchId),
                eq(academicSession.isCurrent, true),
              ),
            )
            .limit(1)
        : Promise.resolve([]),
      db
        .select({
          id: externalAccount.id,
          studentId: externalAccount.studentId,
          platform: externalAccount.platform,
          handle: externalAccount.handle,
          profileUrl: externalAccount.profileUrl,
          ownershipVerifiedAt: externalAccount.ownershipVerifiedAt,
          active: externalAccount.active,
        })
        .from(externalAccount)
        .where(and(eq(externalAccount.studentId, studentId), eq(externalAccount.active, true))),
      db
        .select({
          studentId: codingMetricsCurrent.studentId,
          platform: codingMetricsCurrent.platform,
          rating: codingMetricsCurrent.rating,
          maxRating: codingMetricsCurrent.maxRating,
          rankTitle: codingMetricsCurrent.rankTitle,
          stars: codingMetricsCurrent.stars,
          solvedTotal: codingMetricsCurrent.solvedTotal,
          solvedEasy: codingMetricsCurrent.solvedEasy,
          solvedMedium: codingMetricsCurrent.solvedMedium,
          solvedHard: codingMetricsCurrent.solvedHard,
          contestsCount: codingMetricsCurrent.contestsCount,
          globalRank: codingMetricsCurrent.globalRank,
          streakCurrent: codingMetricsCurrent.streakCurrent,
          streakMax: codingMetricsCurrent.streakMax,
          lastContestDelta: codingMetricsCurrent.lastContestDelta,
          problemPoints: codingMetricsCurrent.problemPoints,
          source: codingMetricsCurrent.source,
          asOf: codingMetricsCurrent.asOf,
        })
        .from(codingMetricsCurrent)
        .where(eq(codingMetricsCurrent.studentId, studentId)),
      db
        .select({
          studentId: ossMetricsCurrent.studentId,
          totalQualifying: ossMetricsCurrent.totalQualifying,
          open: ossMetricsCurrent.open,
          merged: ossMetricsCurrent.merged,
          closedUnmerged: ossMetricsCurrent.closedUnmerged,
          reposCount: ossMetricsCurrent.reposCount,
          orgsCount: ossMetricsCurrent.orgsCount,
          lastPrAt: ossMetricsCurrent.lastPrAt,
          asOf: ossMetricsCurrent.asOf,
        })
        .from(ossMetricsCurrent)
        .where(eq(ossMetricsCurrent.studentId, studentId))
        .limit(1),
      db
        .select({
          studentId: githubActivityCurrent.studentId,
          contributions365d: githubActivityCurrent.contributions365d,
          restrictedContributions365d: githubActivityCurrent.restrictedContributions365d,
          asOf: githubActivityCurrent.asOf,
        })
        .from(githubActivityCurrent)
        .where(eq(githubActivityCurrent.studentId, studentId))
        .limit(1),
      db
        .select({
          repoFullName: ghRepository.fullName,
          repoHtmlUrl: ghRepository.htmlUrl,
          ownerLogin: ghOwner.login,
          ownerType: ghOwner.type,
          ownerHtmlUrl: ghOwner.htmlUrl,
        })
        .from(ghPullRequest)
        .innerJoin(externalAccount, eq(externalAccount.id, ghPullRequest.externalAccountId))
        .innerJoin(ghRepository, eq(ghRepository.id, ghPullRequest.repositoryId))
        .innerJoin(ghOwner, eq(ghOwner.id, ghRepository.ownerId))
        .where(
          and(
            eq(ghPullRequest.studentId, studentId),
            eq(ghPullRequest.qualifying, true),
            eq(externalAccount.active, true),
          ),
        ),
      db
        .select({
          id: workItem.id,
          studentId: workItem.studentId,
          campusId: workItem.campusId,
          kind: workItem.kind,
          status: workItem.status,
          title: workItem.title,
          verifiedAt: workItem.verifiedAt,
        })
        .from(workItem)
        .where(
          and(
            eq(workItem.studentId, studentId),
            eq(workItem.status, "verified"),
            isNull(workItem.deletedAt),
            isNull(workItem.archivedAt),
            inArray(workItem.kind, ["project", "achievement", "hackathon", "certificate"]),
          ),
        )
        .orderBy(desc(workItem.verifiedAt), desc(workItem.createdAt), workItem.id),
      db
        .select({
          platform: codingMetricsHistory.platform,
          rating: codingMetricsHistory.rating,
          solvedTotal: codingMetricsHistory.solvedTotal,
          capturedAt: codingMetricsHistory.capturedAt,
        })
        .from(codingMetricsHistory)
        .where(eq(codingMetricsHistory.studentId, studentId))
        .orderBy(desc(codingMetricsHistory.capturedAt))
        .limit(260),
    ]);

    const studentAudiences: Record<string, FieldAudienceCeiling> = {};
    for (const ov of overrideRows) {
      studentAudiences[ov.fieldKey] = mapStudentOverrideAudience(ov.audience);
    }
    const visibility: FieldOverrides = {
      hqAudiences,
      studentAudiences,
      shareResumeWithMembers: subject.profile.shareResumeWithMembers,
    };

    const syncRows = accountRows.length
      ? await db
          .select({
            externalAccountId: platformSyncState.externalAccountId,
            status: platformSyncState.status,
            lastAttemptAt: platformSyncState.lastAttemptAt,
            lastSuccessAt: platformSyncState.lastSuccessAt,
          })
          .from(platformSyncState)
          .where(
            inArray(
              platformSyncState.externalAccountId,
              accountRows.map((a) => a.id),
            ),
          )
      : [];

    const projectedStudent = project(subject.student, "student", "members", visibility);
    const projectedCampus = project(subject.campus, "campus", "members", visibility);
    const projectedProfile = project(
      subject.profile as unknown as Record<string, unknown>,
      "student_profile",
      "members",
      visibility,
    );
    const projectedEnrolment = subject.enrolment
      ? project(subject.enrolment, "enrolment", "members", visibility)
      : {};
    const projectedBatch = subject.batch
      ? project(subject.batch, "batch", "members", visibility)
      : {};
    const projectedYear = currentSessionYear[0]
      ? project(currentSessionYear[0], "batch_session_year", "members", visibility)
      : {};

    const syncByAccountId = new Map(syncRows.map((s) => [s.externalAccountId, s]));
    const projectedAccountByPlatform = new Map<
      string,
      {
        handle: string | null;
        profileUrl: string | null;
        ownershipVerified: boolean;
        syncStatus: MemberSyncState | null;
        lastSuccessAt: Date | null;
      }
    >();

    for (const acc of accountRows) {
      const pa = project(acc, "external_account", "members", visibility);
      const platform = asString(pa.platform);
      if (!platform) continue;
      const syncRow = syncByAccountId.get(acc.id);
      const projectedSync = syncRow
        ? project(syncRow, "platform_sync_state", "members", visibility)
        : {};
      projectedAccountByPlatform.set(platform, {
        handle: asString(pa.handle),
        profileUrl: asString(pa.profileUrl),
        ownershipVerified: pa.ownershipVerifiedAt instanceof Date,
        syncStatus: syncRow
          ? ((asString(projectedSync.status) as MemberSyncState | null) ?? "not_available")
          : "pending_first_sync",
        lastSuccessAt: asDate(projectedSync.lastSuccessAt),
      });
    }

    // External buttons in header (plan.md §11.3, Prompt 20.4)
    const links: MemberProfileLink[] = [];
    const githubAcc = projectedAccountByPlatform.get("github");
    const githubUrl = githubAcc?.profileUrl ?? asString(projectedProfile.githubUrl);
    if (githubUrl) links.push({ platform: "github", label: "GitHub", url: githubUrl });
    const linkedinUrl = asString(projectedProfile.linkedinUrl);
    if (linkedinUrl) links.push({ platform: "linkedin", label: "LinkedIn", url: linkedinUrl });

    const codingLinkOrder: readonly (readonly [CodingDetailPlatform, string])[] = [
      ["leetcode", "LeetCode"],
      ["codeforces", "Codeforces"],
      ["codechef", "CodeChef"],
      ["gfg", "GeeksforGeeks"],
      ["hackerrank", "HackerRank"],
    ];
    for (const [platform, label] of codingLinkOrder) {
      const url = projectedAccountByPlatform.get(platform)?.profileUrl;
      if (url) links.push({ platform, label, url });
    }

    const portfolioUrl = asString(projectedProfile.portfolioUrl);
    if (portfolioUrl) links.push({ platform: "portfolio", label: "Portfolio", url: portfolioUrl });

    // Resume ONLY when shared & allowed by the members projector.
    const resumeUrl = asString(projectedProfile.resumeUrl);
    if (resumeUrl) links.push({ platform: "resume", label: "Resume", url: resumeUrl });

    if (Array.isArray(projectedProfile.otherLinks)) {
      for (const extra of projectedProfile.otherLinks) {
        if (
          extra &&
          typeof extra === "object" &&
          typeof (extra as { label?: unknown }).label === "string" &&
          typeof (extra as { url?: unknown }).url === "string"
        ) {
          links.push({
            platform: "other",
            label: (extra as { label: string }).label,
            url: (extra as { url: string }).url,
          });
        }
      }
    }

    // Competitive programming cards
    const metricsByPlatform = new Map(codingMetricRows.map((m) => [m.platform, m]));
    const coding: MemberCodingCard[] = CODING_DETAIL_PLATFORMS.map((platform) => {
      const acc = projectedAccountByPlatform.get(platform);
      const rawMetric = metricsByPlatform.get(platform);
      const pm = rawMetric
        ? project(
            rawMetric as unknown as Record<string, unknown>,
            "coding_metrics_current",
            "members",
            visibility,
          )
        : {};
      const state: MemberSyncState = acc ? (acc.syncStatus ?? "pending_first_sync") : "not_linked";
      const history = acc
        ? codingHistoryRows
            .filter((row) => row.platform === platform)
            .map((row) => {
              const projected = project(row, "coding_metrics_history", "members", visibility);
              return {
                at: asDate(projected.capturedAt),
                rating: numOrNull(projected.rating),
                solvedTotal: numOrNull(projected.solvedTotal),
              };
            })
            .filter(
              (row): row is { at: Date; rating: number | null; solvedTotal: number | null } =>
                row.at !== null,
            )
            .reverse()
        : [];
      return {
        platform,
        handle: acc?.handle ?? null,
        profileUrl: acc?.profileUrl ?? null,
        state,
        rating: numOrNull(pm.rating),
        maxRating: numOrNull(pm.maxRating),
        rankTitle: asString(pm.rankTitle),
        stars: numOrNull(pm.stars),
        solvedTotal: numOrNull(pm.solvedTotal),
        solvedEasy: numOrNull(pm.solvedEasy),
        solvedMedium: numOrNull(pm.solvedMedium),
        solvedHard: numOrNull(pm.solvedHard),
        contestsCount: numOrNull(pm.contestsCount),
        globalRank: numOrNull(pm.globalRank),
        streakCurrent: numOrNull(pm.streakCurrent),
        streakMax: numOrNull(pm.streakMax),
        lastContestDelta: numOrNull(pm.lastContestDelta),
        problemPoints: numOrNull(pm.problemPoints),
        source: pm.source === "api" || pm.source === "manual" ? pm.source : null,
        asOf: asDate(pm.asOf),
        lastSuccessAt: acc?.lastSuccessAt ?? null,
        history,
      };
    });

    // Open Source summary
    const rawOssMetrics = ossMetricRows[0]
      ? project(ossMetricRows[0], "oss_metrics_current", "members", visibility)
      : null;
    const rawActivity = githubActivityRows[0]
      ? project(githubActivityRows[0], "github_activity_current", "members", visibility)
      : null;
    const orgCounts = new Map<string, { login: string; htmlUrl: string; count: number }>();
    const repoCounts = new Map<string, { fullName: string; htmlUrl: string; count: number }>();
    for (const prRow of qualifyingPrRows) {
      const pRepo = project(
        { fullName: prRow.repoFullName, htmlUrl: prRow.repoHtmlUrl },
        "gh_repository",
        "members",
        visibility,
      );
      const fullName = asString(pRepo.fullName);
      const repoUrl = asString(pRepo.htmlUrl);
      if (fullName && repoUrl) {
        const existing = repoCounts.get(fullName);
        repoCounts.set(fullName, {
          fullName,
          htmlUrl: repoUrl,
          count: (existing?.count ?? 0) + 1,
        });
      }
      const pOwner = project(
        { login: prRow.ownerLogin, type: prRow.ownerType, htmlUrl: prRow.ownerHtmlUrl },
        "gh_owner",
        "members",
        visibility,
      );
      if (pOwner.type === "Organization") {
        const login = asString(pOwner.login);
        const htmlUrl = asString(pOwner.htmlUrl);
        if (login && htmlUrl) {
          const existing = orgCounts.get(login);
          orgCounts.set(login, {
            login,
            htmlUrl,
            count: (existing?.count ?? 0) + 1,
          });
        }
      }
    }

    const publicProfile = githubAcc?.handle
      ? await fetchGithubPublicProfile(githubAcc.handle)
      : null;

    const openSource: MemberOpenSourceSummary = {
      handle: githubAcc?.handle ?? null,
      profileUrl: githubUrl,
      ownershipVerified: githubAcc?.ownershipVerified ?? false,
      state: githubAcc ? (githubAcc.syncStatus ?? "pending_first_sync") : "not_linked",
      lastSuccessAt: githubAcc?.lastSuccessAt ?? null,
      publicProfile,
      metrics:
        rawOssMetrics &&
        typeof rawOssMetrics.totalQualifying === "number" &&
        typeof rawOssMetrics.open === "number" &&
        typeof rawOssMetrics.merged === "number" &&
        typeof rawOssMetrics.closedUnmerged === "number" &&
        typeof rawOssMetrics.reposCount === "number" &&
        typeof rawOssMetrics.orgsCount === "number" &&
        rawOssMetrics.asOf instanceof Date
          ? {
              totalQualifying: rawOssMetrics.totalQualifying,
              open: rawOssMetrics.open,
              merged: rawOssMetrics.merged,
              closedUnmerged: rawOssMetrics.closedUnmerged,
              reposCount: rawOssMetrics.reposCount,
              orgsCount: rawOssMetrics.orgsCount,
              lastPrAt: asDate(rawOssMetrics.lastPrAt),
              asOf: rawOssMetrics.asOf,
            }
          : null,
      activity:
        rawActivity &&
        typeof rawActivity.contributions365d === "number" &&
        typeof rawActivity.restrictedContributions365d === "number" &&
        rawActivity.asOf instanceof Date
          ? {
              contributions365d: rawActivity.contributions365d,
              restrictedContributions365d: rawActivity.restrictedContributions365d,
              asOf: rawActivity.asOf,
            }
          : null,
      topOrganisations: [...orgCounts.values()]
        .sort((a, b) => b.count - a.count || a.login.localeCompare(b.login))
        .slice(0, 5),
      topRepositories: [...repoCounts.values()]
        .sort((a, b) => b.count - a.count || a.fullName.localeCompare(b.fullName))
        .slice(0, 5),
    };

    // Verified work subtypes
    const projectIds = verifiedWorkRows.filter((w) => w.kind === "project").map((w) => w.id);
    const achievementIds = verifiedWorkRows
      .filter((w) => w.kind === "achievement")
      .map((w) => w.id);
    const hackathonIds = verifiedWorkRows.filter((w) => w.kind === "hackathon").map((w) => w.id);
    const certificateIds = verifiedWorkRows
      .filter((w) => w.kind === "certificate")
      .map((w) => w.id);

    const [projectRows, achievementRows, hackathonRows, certificateRows] = await Promise.all([
      projectIds.length
        ? db.select().from(projectTable).where(inArray(projectTable.workItemId, projectIds))
        : Promise.resolve([]),
      achievementIds.length
        ? db.select().from(achievement).where(inArray(achievement.workItemId, achievementIds))
        : Promise.resolve([]),
      hackathonIds.length
        ? db.select().from(hackathonEntry).where(inArray(hackathonEntry.workItemId, hackathonIds))
        : Promise.resolve([]),
      certificateIds.length
        ? db.select().from(certificate).where(inArray(certificate.workItemId, certificateIds))
        : Promise.resolve([]),
    ]);

    const projectById = new Map(projectRows.map((r) => [r.workItemId, r]));
    const achievementById = new Map(achievementRows.map((r) => [r.workItemId, r]));
    const hackathonById = new Map(hackathonRows.map((r) => [r.workItemId, r]));
    const certificateById = new Map(certificateRows.map((r) => [r.workItemId, r]));

    const projects: MemberProjectCard[] = [];
    const achievements: MemberAchievementCard[] = [];
    const hackathons: MemberHackathonCard[] = [];
    const certificates: MemberCertificateCard[] = [];

    for (const rawItem of verifiedWorkRows) {
      if (rawItem.status !== "verified") continue;
      const workVisibility: FieldOverrides = { ...visibility, workStatus: rawItem.status };
      const pItem = project(rawItem, "work_item", "members", workVisibility);
      const id = asString(pItem.id);
      const title = asString(pItem.title);
      if (!id || !title) continue;

      if (rawItem.kind === "project") {
        const sub = projectById.get(rawItem.id);
        if (!sub) continue;
        const pd = project(
          sub as unknown as Record<string, unknown>,
          "project",
          "members",
          workVisibility,
        );
        const team = Array.isArray(pd.team)
          ? pd.team
              .filter(
                (m): m is { name: string; role: string } =>
                  Boolean(m) &&
                  typeof m === "object" &&
                  typeof (m as { name?: unknown }).name === "string",
              )
              .map((m) => ({
                name: m.name,
                role: typeof m.role === "string" ? m.role : "",
              }))
          : [];
        projects.push({
          id,
          title,
          shortDesc: asString(pd.shortDesc),
          longDesc: asString(pd.longDesc),
          category: asString(pd.category),
          role: asString(pd.role),
          techTags: Array.isArray(pd.techTags)
            ? pd.techTags.filter((t): t is string => typeof t === "string")
            : [],
          liveUrl: asString(pd.liveUrl),
          repoUrl: asString(pd.repoUrl),
          demoVideoUrl: asString(pd.demoVideoUrl),
          team,
          startedOn: asString(pd.startedOn),
          completedOn: asString(pd.completedOn),
          verifiedAt: asDate(pItem.verifiedAt),
        });
      } else if (rawItem.kind === "achievement") {
        const sub = achievementById.get(rawItem.id);
        if (!sub) continue;
        const pd = project(
          sub as unknown as Record<string, unknown>,
          "achievement",
          "members",
          workVisibility,
        );
        achievements.push({
          id,
          title,
          description: asString(pd.description),
          issuer: asString(pd.issuer),
          eventName: asString(pd.eventName),
          achievedOn: asString(pd.achievedOn),
          resultRank: asString(pd.resultRank),
          category: asString(pd.category),
          proofUrl: asString(pd.proofUrl),
          relatedUrl: asString(pd.relatedUrl),
        });
      } else if (rawItem.kind === "hackathon") {
        const sub = hackathonById.get(rawItem.id);
        if (!sub) continue;
        const pd = project(
          sub as unknown as Record<string, unknown>,
          "hackathon_entry",
          "members",
          workVisibility,
        );
        hackathons.push({
          id,
          title,
          eventName: asString(pd.eventName),
          organiser: asString(pd.organiser),
          level: asString(pd.level),
          result: asString(pd.result),
          eventDate: asString(pd.eventDate),
          proofUrl: asString(pd.proofUrl),
        });
      } else if (rawItem.kind === "certificate") {
        const sub = certificateById.get(rawItem.id);
        if (!sub) continue;
        const pd = project(
          sub as unknown as Record<string, unknown>,
          "certificate",
          "members",
          workVisibility,
        );
        certificates.push({
          id,
          title,
          issuer: asString(pd.issuer),
          area: asString(pd.area),
          grade: asString(pd.grade),
          issuedOn: asString(pd.issuedOn),
          credentialId: asString(pd.credentialId),
          verificationUrl: asString(pd.verificationUrl),
        });
      }
    }

    return {
      isOwn,
      studentId: asString(projectedStudent.id),
      profileSlug: asString(projectedProfile.profileSlug),
      fullName: asString(projectedStudent.fullName),
      campusLabel:
        typeof projectedStudent.campusId === "string"
          ? (asString(projectedCampus.displayLabel) ?? asString(projectedCampus.name))
          : null,
      batchLabel: projectedEnrolment.batchId ? asString(projectedBatch.label) : null,
      yearOfStudy: projectedEnrolment.batchId ? asNumber(projectedYear.yearOfStudy) : null,
      track: asString(projectedProfile.track),
      about: {
        bio: asString(projectedProfile.bio),
        skills: Array.isArray(projectedProfile.skills)
          ? projectedProfile.skills.filter((s): s is string => typeof s === "string")
          : [],
        interests: Array.isArray(projectedProfile.interests)
          ? projectedProfile.interests.filter((s): s is string => typeof s === "string")
          : [],
      },
      links,
      coding,
      openSource,
      projects,
      achievements,
      hackathons,
      certificates,
    };
  });
}
