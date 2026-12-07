import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { z } from "zod";

import { campusCondition, getDb, schema, type Executor } from "@campus-msot/db";

import {
  allowedKeysFor,
  ForbiddenError,
  project,
  type FieldAudienceCeiling,
  type FieldOverrides,
  type Scope,
} from "../authz";
import { assertValidScope } from "./index";
import { getHqFieldAudiences, memberFieldVisible } from "./profile-visibility";

const {
  batch,
  campus,
  enrolment,
  externalAccount,
  fieldVisibilityOverride,
  student,
  studentProfile,
} = schema;

export const DIRECTORY_PAGE_SIZE = 24;

export const DIRECTORY_PLATFORMS = [
  "github",
  "linkedin",
  "leetcode",
  "codeforces",
  "codechef",
  "gfg",
  "hackerrank",
  "portfolio",
] as const;

export type DirectoryPlatform = (typeof DIRECTORY_PLATFORMS)[number];

const optionalTrimmed = (max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().trim().max(max).optional(),
  );

const optionalUuid = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
  z.uuid().optional(),
);

export const directoryQuerySchema = z.object({
  q: optionalTrimmed(100),
  campusId: optionalUuid,
  batchId: optionalUuid,
  track: optionalTrimmed(80),
  skills: optionalTrimmed(200),
  platform: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.enum(DIRECTORY_PLATFORMS).optional(),
  ),
  page: z.coerce.number().int().min(1).default(1),
});

export type DirectoryQueryInput = z.input<typeof directoryQuerySchema>;
export type DirectoryQuery = z.output<typeof directoryQuerySchema>;

export interface DirectoryCard {
  readonly id: string | null;
  readonly fullName: string | null;
  readonly profileSlug: string | null;
  readonly campusId: string | null;
  readonly campusLabel: string | null;
  readonly batchLabel: string | null;
  readonly track: string | null;
  readonly skills: readonly string[];
  readonly platforms: readonly DirectoryPlatform[];
}

export interface DirectoryResult {
  readonly rows: readonly DirectoryCard[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly crossCampusAllowed: boolean;
}

export interface DirectoryFilterOptions {
  readonly crossCampusAllowed: boolean;
  readonly campuses: readonly { readonly id: string; readonly label: string }[];
  readonly batches: readonly {
    readonly id: string;
    readonly campusId: string;
    readonly label: string;
  }[];
  readonly tracks: readonly string[];
  readonly skills: readonly string[];
}

function assertDirectoryScope(scope: Scope, requestedCampusId?: string): void {
  assertValidScope(scope);
  if (scope.audience === "anonymous") {
    throw new ForbiddenError("Authentication is required.", "role_forbidden");
  }
  if (
    requestedCampusId &&
    scope.campusIds !== "all" &&
    !scope.campusIds.includes(requestedCampusId)
  ) {
    throw new ForbiddenError("Cross-campus directory access is disabled.", "campus_scope_mismatch");
  }
}

function mapStudentOverrideAudience(
  choice: "members" | "campus_admin" | "super_admin",
): FieldAudienceCeiling {
  return choice === "campus_admin" ? "campus_admin_student" : choice;
}

function platformPredicate(
  platform: DirectoryPlatform,
  hqAudiences: FieldOverrides["hqAudiences"],
): SQL {
  if (platform === "linkedin") {
    return and(
      memberFieldVisible("student_profile", "linkedinUrl", hqAudiences),
      isNotNull(studentProfile.linkedinUrl),
    )!;
  }
  if (platform === "portfolio") {
    return and(
      memberFieldVisible("student_profile", "portfolioUrl", hqAudiences),
      isNotNull(studentProfile.portfolioUrl),
    )!;
  }
  const accountMatch = sql`(${memberFieldVisible("external_account", "platform", hqAudiences)} AND EXISTS (SELECT 1 FROM external_account ea WHERE ea.student_id = ${student.id} AND ea.platform = ${platform} AND ea.active = true))`;
  if (platform === "github") {
    return sql`((${memberFieldVisible("student_profile", "githubUrl", hqAudiences)} AND ${isNotNull(studentProfile.githubUrl)}) OR ${accountMatch})`;
  }
  return accountMatch;
}

function splitSkillTokens(raw: string): string[] {
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .slice(0, 10);
}

/**
 * Student directory (Prompt 20.3; plan.md §11.3, §4.6 DS-3/DS-4):
 * - Own campus, or all campuses when `directory.crossCampus` is enabled (`scope.campusIds`);
 * - Active students only (`student.status = 'active'`);
 * - Trigram search on name and skills;
 * - Filters for campus (when cross-campus), batch, track, skills, and linked platforms;
 * - Every returned field is projected strictly for the `members` audience.
 */
export async function listDirectory(
  scope: Scope,
  rawQuery: DirectoryQueryInput = {},
  db: Executor = getDb(),
): Promise<DirectoryResult> {
  const query = directoryQuerySchema.parse(rawQuery);
  assertDirectoryScope(scope, query.campusId);

  const hqAudiences = await getHqFieldAudiences(db);
  const memberOverrides: FieldOverrides = { hqAudiences };
  const allowedStudent = new Set(allowedKeysFor("student", "members", memberOverrides));
  const allowedProfile = new Set(allowedKeysFor("student_profile", "members", memberOverrides));

  const canSeeFullName = allowedStudent.has("fullName");
  const canSeeSkills = allowedProfile.has("skills");
  const nameVisible = memberFieldVisible("student", "fullName", hqAudiences);
  const campusVisible = memberFieldVisible("student", "campusId", hqAudiences);
  const trackVisible = memberFieldVisible("student_profile", "track", hqAudiences);
  const skillsVisible = memberFieldVisible("student_profile", "skills", hqAudiences);
  const batchVisible = and(
    memberFieldVisible("enrolment", "batchId", hqAudiences),
    memberFieldVisible("batch", "label", hqAudiences),
  );

  const conditions: (SQL | undefined)[] = [
    eq(student.status, "active"),
    campusCondition(student.campusId, scope.campusIds),
    query.campusId ? and(campusVisible, eq(student.campusId, query.campusId)) : undefined,
    query.batchId ? and(batchVisible, eq(enrolment.batchId, query.batchId)) : undefined,
    query.track ? and(trackVisible, ilike(studentProfile.track, query.track)) : undefined,
  ];

  if (query.skills) {
    if (!canSeeSkills) {
      conditions.push(sql`false`);
    } else {
      for (const token of splitSkillTokens(query.skills)) {
        conditions.push(
          sql`(${skillsVisible} AND EXISTS (SELECT 1 FROM unnest(${studentProfile.skills}) AS sk WHERE sk ILIKE ${`%${token}%`}))`,
        );
      }
    }
  }

  if (query.platform) {
    conditions.push(platformPredicate(query.platform, hqAudiences));
  }

  if (query.q) {
    const q = query.q;
    const likePattern = `%${q}%`;
    const searchBranches: SQL[] = [];
    if (canSeeFullName) {
      searchBranches.push(
        sql`(${nameVisible} AND (${student.fullName} ILIKE ${likePattern} OR ${q} <% ${student.fullName} OR ${q} % ${student.fullName}))`,
      );
    }
    if (canSeeSkills) {
      searchBranches.push(
        sql`(${skillsVisible} AND (student_skills_text(${studentProfile.skills}) ILIKE ${likePattern} OR ${q} <% student_skills_text(${studentProfile.skills}) OR EXISTS (SELECT 1 FROM unnest(${studentProfile.skills}) AS sk WHERE sk ILIKE ${likePattern} OR ${q} <% sk OR ${q} % sk)))`,
      );
    }
    conditions.push(searchBranches.length > 0 ? or(...searchBranches) : sql`false`);
  }

  const where = and(...conditions);

  const [{ total: rawTotal } = { total: 0 }] = await db
    .select({ total: count() })
    .from(student)
    .innerJoin(campus, eq(campus.id, student.campusId))
    .leftJoin(studentProfile, eq(studentProfile.studentId, student.id))
    .leftJoin(enrolment, and(eq(enrolment.studentId, student.id), eq(enrolment.isActive, true)))
    .where(where);

  const total = Number(rawTotal ?? 0);
  if (total === 0) {
    return {
      rows: [],
      total: 0,
      page: 1,
      pageSize: DIRECTORY_PAGE_SIZE,
      crossCampusAllowed: scope.campusIds === "all",
    };
  }

  const offset = (query.page - 1) * DIRECTORY_PAGE_SIZE;
  const orderByClauses = query.q
    ? [
        desc(
          sql<number>`GREATEST(
            CASE WHEN ${nameVisible} THEN similarity(${student.fullName}, ${query.q}) ELSE 0 END,
            CASE WHEN ${skillsVisible} THEN similarity(student_skills_text(${studentProfile.skills}), ${query.q}) ELSE 0 END
          )`,
        ),
        asc(sql`CASE WHEN ${nameVisible} THEN ${student.fullName} ELSE NULL END`),
        asc(student.id),
      ]
    : [asc(sql`CASE WHEN ${nameVisible} THEN ${student.fullName} ELSE NULL END`), asc(student.id)];

  const rawRows = await db
    .select({
      id: student.id,
      campusId: student.campusId,
      fullName: student.fullName,
      campusName: campus.name,
      campusDisplayLabel: campus.displayLabel,
      batchId: enrolment.batchId,
      batchLabel: batch.label,
      profileSlug: studentProfile.profileSlug,
      track: studentProfile.track,
      skills: studentProfile.skills,
      githubUrl: studentProfile.githubUrl,
      linkedinUrl: studentProfile.linkedinUrl,
      portfolioUrl: studentProfile.portfolioUrl,
    })
    .from(student)
    .innerJoin(campus, eq(campus.id, student.campusId))
    .leftJoin(studentProfile, eq(studentProfile.studentId, student.id))
    .leftJoin(enrolment, and(eq(enrolment.studentId, student.id), eq(enrolment.isActive, true)))
    .leftJoin(batch, eq(batch.id, enrolment.batchId))
    .where(where)
    .orderBy(...orderByClauses)
    .limit(DIRECTORY_PAGE_SIZE)
    .offset(offset);

  const studentIds = rawRows.map((r) => r.id);
  const [accountRows, overrideRows] = studentIds.length
    ? await Promise.all([
        db
          .select({
            studentId: externalAccount.studentId,
            platform: externalAccount.platform,
            active: externalAccount.active,
          })
          .from(externalAccount)
          .where(
            and(inArray(externalAccount.studentId, studentIds), eq(externalAccount.active, true)),
          ),
        db
          .select({
            studentId: fieldVisibilityOverride.studentId,
            fieldKey: fieldVisibilityOverride.fieldKey,
            audience: fieldVisibilityOverride.audience,
          })
          .from(fieldVisibilityOverride)
          .where(inArray(fieldVisibilityOverride.studentId, studentIds)),
      ])
    : [[], []];

  const accountsByStudent = new Map<string, Array<{ platform: string; active: boolean }>>();
  for (const acc of accountRows) {
    const list = accountsByStudent.get(acc.studentId) ?? [];
    list.push({ platform: acc.platform, active: acc.active });
    accountsByStudent.set(acc.studentId, list);
  }

  const overridesByStudent = new Map<string, Record<string, FieldAudienceCeiling>>();
  for (const ov of overrideRows) {
    const map = overridesByStudent.get(ov.studentId) ?? {};
    map[ov.fieldKey] = mapStudentOverrideAudience(ov.audience);
    overridesByStudent.set(ov.studentId, map);
  }

  const rows: DirectoryCard[] = rawRows.map((row) => {
    const studentAudiences = overridesByStudent.get(row.id);
    const overrides: FieldOverrides = { hqAudiences, studentAudiences };

    const projectedStudent = project(
      { id: row.id, campusId: row.campusId, fullName: row.fullName },
      "student",
      "members",
      overrides,
    );
    const projectedEnrolment = project({ batchId: row.batchId }, "enrolment", "members", overrides);
    const projectedBatch = project({ label: row.batchLabel }, "batch", "members", overrides);
    const projectedProfile = project(
      {
        profileSlug: row.profileSlug,
        track: row.track,
        skills: row.skills ?? [],
        githubUrl: row.githubUrl,
        linkedinUrl: row.linkedinUrl,
        portfolioUrl: row.portfolioUrl,
      },
      "student_profile",
      "members",
      overrides,
    );

    const platformSet = new Set<DirectoryPlatform>();
    if (typeof projectedProfile.githubUrl === "string") platformSet.add("github");
    if (typeof projectedProfile.linkedinUrl === "string") platformSet.add("linkedin");
    if (typeof projectedProfile.portfolioUrl === "string") platformSet.add("portfolio");
    for (const acc of accountsByStudent.get(row.id) ?? []) {
      const projectedAcc = project(acc, "external_account", "members", overrides);
      if (
        typeof projectedAcc.platform === "string" &&
        (DIRECTORY_PLATFORMS as readonly string[]).includes(projectedAcc.platform)
      ) {
        platformSet.add(projectedAcc.platform as DirectoryPlatform);
      }
    }

    const platforms = DIRECTORY_PLATFORMS.filter((p) => platformSet.has(p));

    return {
      id: typeof projectedStudent.id === "string" ? projectedStudent.id : null,
      fullName: typeof projectedStudent.fullName === "string" ? projectedStudent.fullName : null,
      profileSlug:
        typeof projectedProfile.profileSlug === "string" ? projectedProfile.profileSlug : null,
      campusId: typeof projectedStudent.campusId === "string" ? projectedStudent.campusId : null,
      campusLabel:
        typeof projectedStudent.campusId === "string"
          ? (row.campusDisplayLabel ?? row.campusName)
          : null,
      batchLabel: projectedEnrolment.batchId ? (projectedBatch.label ?? null) : null,
      track: typeof projectedProfile.track === "string" ? projectedProfile.track : null,
      skills: Array.isArray(projectedProfile.skills) ? projectedProfile.skills : [],
      platforms,
    };
  });

  return {
    rows,
    total,
    page: query.page,
    pageSize: DIRECTORY_PAGE_SIZE,
    crossCampusAllowed: scope.campusIds === "all",
  };
}

/**
 * Scoped filter dropdown options for `/app/students`: campuses (only when cross-campus is enabled),
 * batches, tracks, and popular skills across active students inside `scope`.
 */
export async function getDirectoryFilterOptions(
  scope: Scope,
  params: { readonly campusId?: string } = {},
  db: Executor = getDb(),
): Promise<DirectoryFilterOptions> {
  assertDirectoryScope(scope, params.campusId);
  const crossCampusAllowed = scope.campusIds === "all";
  const hqAudiences = await getHqFieldAudiences(db);
  const allowedProfile = new Set(allowedKeysFor("student_profile", "members", { hqAudiences }));
  const canSeeCampus = allowedKeysFor("student", "members", { hqAudiences }).includes("campusId");
  const canSeeBatch =
    allowedKeysFor("enrolment", "members", { hqAudiences }).includes("batchId") &&
    allowedKeysFor("batch", "members", { hqAudiences }).includes("label") &&
    allowedKeysFor("batch", "members", { hqAudiences }).includes("campusId");

  const [campusRows, batchRows, profileRows] = await Promise.all([
    crossCampusAllowed && canSeeCampus
      ? db
          .select({
            id: campus.id,
            name: campus.name,
            displayLabel: campus.displayLabel,
          })
          .from(campus)
          .where(eq(campus.status, "active"))
          .orderBy(asc(campus.name))
      : Promise.resolve([]),
    canSeeBatch && canSeeCampus
      ? db
          .select({ id: batch.id, campusId: batch.campusId, label: batch.label })
          .from(batch)
          .where(
            and(
              eq(batch.status, "active"),
              campusCondition(batch.campusId, scope.campusIds),
              params.campusId ? eq(batch.campusId, params.campusId) : undefined,
            ),
          )
          .orderBy(desc(batch.startYear), asc(batch.label))
      : Promise.resolve([]),
    allowedProfile.has("track") || allowedProfile.has("skills")
      ? db
          .select({
            track: sql<
              string | null
            >`CASE WHEN ${memberFieldVisible("student_profile", "track", hqAudiences)} THEN ${studentProfile.track} ELSE NULL END`,
            skills: sql<
              string[]
            >`CASE WHEN ${memberFieldVisible("student_profile", "skills", hqAudiences)} THEN ${studentProfile.skills} ELSE ARRAY[]::text[] END`,
          })
          .from(student)
          .innerJoin(studentProfile, eq(studentProfile.studentId, student.id))
          .where(
            and(
              eq(student.status, "active"),
              campusCondition(student.campusId, scope.campusIds),
              params.campusId ? eq(student.campusId, params.campusId) : undefined,
            ),
          )
      : Promise.resolve([]),
  ]);

  const tracksSet = new Set<string>();
  const skillCounts = new Map<string, number>();
  for (const row of profileRows) {
    if (allowedProfile.has("track") && row.track && row.track.trim().length > 0) {
      tracksSet.add(row.track.trim());
    }
    if (allowedProfile.has("skills") && Array.isArray(row.skills)) {
      for (const skill of row.skills) {
        const trimmed = skill.trim();
        if (trimmed.length > 0) {
          skillCounts.set(trimmed, (skillCounts.get(trimmed) ?? 0) + 1);
        }
      }
    }
  }

  const tracks = [...tracksSet].sort((a, b) => a.localeCompare(b));
  const skills = [...skillCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 30)
    .map(([skill]) => skill);

  return {
    crossCampusAllowed,
    campuses: campusRows.map((c) => ({ id: c.id, label: c.displayLabel ?? c.name })),
    batches: batchRows,
    tracks,
    skills,
  };
}
