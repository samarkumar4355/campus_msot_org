import { and, asc, count, eq, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";

import { getDb, schema, type Executor } from "@campus-msot/db";

import { action, can, ForbiddenError, NotFoundError, type Scope, type Viewer } from "../authz";
import { auditedRead } from "../authz/read-audit";
import { assertValidScope } from "../dal";
import { getSetting } from "../settings";

const optionalText = z.string().trim().max(160).optional();
const blankIsUndefined = (value: unknown): unknown => (value === "" ? undefined : value);
const optionalNumber = (minimum: number, maximum?: number) =>
  z.preprocess(
    blankIsUndefined,
    z.coerce
      .number()
      .min(minimum)
      .max(maximum ?? Number.MAX_SAFE_INTEGER)
      .optional(),
  );
const optionalInteger = (minimum: number, maximum: number) =>
  z.preprocess(blankIsUndefined, z.coerce.number().int().min(minimum).max(maximum).optional());
const optionalDate = z.preprocess(blankIsUndefined, z.iso.date().optional());
const optionalEnum = <T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess(blankIsUndefined, z.enum(values).optional());
export const opportunityFiltersSchema = z.object({
  category: optionalEnum(["hackathon", "fellowship", "internship", "job", "other"]),
  year: optionalInteger(1, 6),
  deadlineFrom: optionalDate,
  deadlineTo: optionalDate,
  closingSoon: z.preprocess(
    blankIsUndefined,
    z
      .union([z.literal(true), z.literal("true")])
      .transform(() => true)
      .optional(),
  ),
  age: optionalInteger(14, 100),
  gender: optionalEnum(["any", "women_only", "women_and_nonbinary", "other"]),
  paid: optionalEnum(["paid", "unpaid"]),
  compMin: optionalNumber(0),
  compMax: optionalNumber(0),
  location: optionalText,
  mode: optionalEnum(["remote", "hybrid", "onsite"]),
  skills: optionalText,
  degree: optionalText,
  branch: optionalText,
  experience: optionalText,
  organiser: optionalText,
  keyword: optionalText,
  matchesProfile: z.preprocess(
    blankIsUndefined,
    z
      .union([z.literal(true), z.literal("true")])
      .transform(() => true)
      .optional(),
  ),
  page: z.coerce.number().int().min(1).max(10000).default(1),
});
export type OpportunityFilters = z.infer<typeof opportunityFiltersSchema>;
export type OpportunityRecord = typeof schema.opportunity.$inferSelect;

interface RosterMatch {
  readonly year: number | null;
  readonly degree: string | null;
  readonly branch: string | null;
}
interface StudentContext {
  readonly studentId: string;
  readonly campusId: string;
  readonly roster: RosterMatch;
}

async function studentContext(viewer: Viewer, scope: Scope, db: Executor): Promise<StudentContext> {
  assertValidScope(scope);
  if (
    !viewer.authenticated ||
    !scope.ownStudentId ||
    scope.audience !== "members" ||
    scope.campusIds === "all" ||
    scope.campusIds.length !== 1
  )
    throw new ForbiddenError("Active student access required.");
  const decision = can(viewer, "opportunities:read");
  if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
  const [row] = await db
    .select({
      studentId: schema.student.id,
      campusId: schema.student.campusId,
      year: schema.batchSessionYear.yearOfStudy,
      programCode: schema.program.code,
    })
    .from(schema.student)
    .innerJoin(
      schema.enrolment,
      and(eq(schema.enrolment.studentId, schema.student.id), eq(schema.enrolment.isActive, true)),
    )
    .innerJoin(schema.batch, eq(schema.batch.id, schema.enrolment.batchId))
    .leftJoin(schema.program, eq(schema.program.id, schema.batch.programId))
    .leftJoin(schema.academicSession, eq(schema.academicSession.isCurrent, true))
    .leftJoin(
      schema.batchSessionYear,
      and(
        eq(schema.batchSessionYear.batchId, schema.batch.id),
        eq(schema.batchSessionYear.sessionId, schema.academicSession.id),
      ),
    )
    .where(
      and(
        eq(schema.student.id, scope.ownStudentId),
        eq(schema.student.status, "active"),
        eq(schema.student.campusId, scope.campusIds[0]),
      ),
    )
    .limit(1);
  if (!row) throw new NotFoundError("Active student not found.");
  const [degree, ...branchParts] = row.programCode?.split("-") ?? [];
  return {
    studentId: row.studentId,
    campusId: row.campusId,
    roster: { year: row.year, degree: degree ?? null, branch: branchParts.join("-") || null },
  };
}

function visibility(campusId: string): SQL {
  return sql`(${schema.opportunity.targetsAll} = true OR EXISTS (SELECT 1 FROM opportunity_target_campus target WHERE target.opportunity_id = ${schema.opportunity.id} AND target.campus_id = ${campusId}::uuid))`;
}

export function profileMatchPredicate(roster: RosterMatch): SQL {
  const predicates: SQL[] = [
    roster.year === null
      ? sql`cardinality(${schema.opportunity.eligYears}) = 0`
      : sql`(cardinality(${schema.opportunity.eligYears}) = 0 OR ${roster.year} = ANY(${schema.opportunity.eligYears}))`,
    roster.degree
      ? sql`(cardinality(${schema.opportunity.eligDegrees}) = 0 OR lower(${roster.degree}) = ANY(SELECT lower(x) FROM unnest(${schema.opportunity.eligDegrees}) AS x))`
      : sql`cardinality(${schema.opportunity.eligDegrees}) = 0`,
    roster.branch
      ? sql`(cardinality(${schema.opportunity.eligBranches}) = 0 OR lower(${roster.branch}) = ANY(SELECT lower(x) FROM unnest(${schema.opportunity.eligBranches}) AS x))`
      : sql`cardinality(${schema.opportunity.eligBranches}) = 0`,
  ];
  return and(...predicates) ?? sql`true`;
}

function filterPredicate(
  filters: OpportunityFilters,
  context: StudentContext,
  now: Date,
  closingSoonDays = 7,
): SQL {
  const t = schema.opportunity;
  const checks: (SQL | undefined)[] = [
    eq(t.publishStatus, "published"),
    visibility(context.campusId),
    or(sql`${t.deadlineAt} IS NULL`, sql`${t.deadlineAt} >= ${now}`),
    filters.category ? sql`${t.category} = ${filters.category}` : undefined,
    filters.year
      ? sql`(cardinality(${t.eligYears}) = 0 OR ${filters.year} = ANY(${t.eligYears}))`
      : undefined,
    filters.deadlineFrom ? sql`${t.deadlineAt} >= ${filters.deadlineFrom}::date` : undefined,
    filters.deadlineTo
      ? sql`${t.deadlineAt} < (${filters.deadlineTo}::date + interval '1 day')`
      : undefined,
    filters.closingSoon
      ? and(
          sql`${t.deadlineAt} >= ${now}`,
          sql`${t.deadlineAt} <= ${new Date(now.getTime() + closingSoonDays * 86400000)}`,
        )
      : undefined,
    filters.age
      ? sql`(${t.eligMinAge} IS NULL OR ${t.eligMinAge} <= ${filters.age}) AND (${t.eligMaxAge} IS NULL OR ${t.eligMaxAge} >= ${filters.age})`
      : undefined,
    filters.gender ? sql`${t.eligGender} = ${filters.gender}` : undefined,
    filters.paid ? eq(t.isPaid, filters.paid === "paid") : undefined,
    filters.compMin !== undefined ? sql`${t.compMax} >= ${filters.compMin}` : undefined,
    filters.compMax !== undefined ? sql`${t.compMin} <= ${filters.compMax}` : undefined,
    filters.location
      ? sql`EXISTS (SELECT 1 FROM unnest(${t.locations}) AS x WHERE x ILIKE ${`%${filters.location}%`})`
      : undefined,
    filters.mode ? sql`${t.mode} = ${filters.mode}` : undefined,
    filters.skills
      ? sql`EXISTS (SELECT 1 FROM unnest(${t.skills}) AS x WHERE x ILIKE ${`%${filters.skills}%`})`
      : undefined,
    filters.degree
      ? sql`EXISTS (SELECT 1 FROM unnest(${t.eligDegrees}) AS x WHERE x ILIKE ${`%${filters.degree}%`})`
      : undefined,
    filters.branch
      ? sql`EXISTS (SELECT 1 FROM unnest(${t.eligBranches}) AS x WHERE x ILIKE ${`%${filters.branch}%`})`
      : undefined,
    filters.experience ? sql`${t.experienceLevel} ILIKE ${`%${filters.experience}%`}` : undefined,
    filters.organiser ? sql`${t.organiser} ILIKE ${`%${filters.organiser}%`}` : undefined,
    filters.keyword
      ? sql`(${t.searchVector} @@ websearch_to_tsquery('english', ${filters.keyword}) OR ${filters.keyword} <% ${t.title} OR ${filters.keyword} <% ${t.organiser})`
      : undefined,
    filters.matchesProfile ? profileMatchPredicate(context.roster) : undefined,
  ];
  return and(...checks) ?? sql`false`;
}

export async function listStudentOpportunities(
  viewer: Viewer,
  scope: Scope,
  rawFilters: unknown,
  db: Executor = getDb(),
  now = new Date(),
) {
  const filters = opportunityFiltersSchema.parse(rawFilters);
  const context = await studentContext(viewer, scope, db);
  const closingSoonDays = filters.closingSoon
    ? await getSetting(db, "opportunities.closingSoonDays")
    : 7;
  const where = filterPredicate(filters, context, now, closingSoonDays);
  const [rows, totals] = await Promise.all([
    db
      .select({
        opportunity: schema.opportunity,
        bookmarked: sql<boolean>`EXISTS (SELECT 1 FROM opportunity_bookmark bookmark WHERE bookmark.opportunity_id = ${schema.opportunity.id} AND bookmark.student_id = ${context.studentId}::uuid)`,
      })
      .from(schema.opportunity)
      .where(where)
      .orderBy(asc(schema.opportunity.deadlineAt), asc(schema.opportunity.id))
      .limit(12)
      .offset((filters.page - 1) * 12),
    db.select({ total: count() }).from(schema.opportunity).where(where),
  ]);
  return {
    rows,
    total: totals[0]?.total ?? 0,
    page: filters.page,
    pageSize: 12,
    roster: context.roster,
  };
}

export async function getStudentOpportunity(
  viewer: Viewer,
  scope: Scope,
  id: string,
  db: Executor = getDb(),
  now = new Date(),
) {
  return auditedRead(scope, id, db, async () => {
    const context = await studentContext(viewer, scope, db);
    const [row] = await db
      .select({
        opportunity: schema.opportunity,
        campusName: schema.campus.name,
        bookmarked: sql<boolean>`EXISTS (SELECT 1 FROM opportunity_bookmark bookmark WHERE bookmark.opportunity_id = ${schema.opportunity.id} AND bookmark.student_id = ${context.studentId}::uuid)`,
      })
      .from(schema.opportunity)
      .leftJoin(schema.campus, eq(schema.campus.id, schema.opportunity.ownerCampusId))
      .where(
        and(
          eq(schema.opportunity.id, id),
          filterPredicate(opportunityFiltersSchema.parse({}), context, now),
        ),
      )
      .limit(1);
    if (!row) throw new NotFoundError("Opportunity not found.");
    return row;
  });
}

export async function listSavedOpportunities(
  viewer: Viewer,
  scope: Scope,
  db: Executor = getDb(),
  now = new Date(),
) {
  const context = await studentContext(viewer, scope, db);
  return db
    .select({ opportunity: schema.opportunity, bookmarked: sql<boolean>`true` })
    .from(schema.opportunity)
    .innerJoin(
      schema.opportunityBookmark,
      and(
        eq(schema.opportunityBookmark.opportunityId, schema.opportunity.id),
        eq(schema.opportunityBookmark.studentId, context.studentId),
      ),
    )
    .where(filterPredicate(opportunityFiltersSchema.parse({}), context, now))
    .orderBy(asc(schema.opportunity.deadlineAt), asc(schema.opportunity.id));
}

const bookmarkInputSchema = z.object({ id: z.uuid(), saved: z.boolean() }).strict();
export const setOpportunityBookmarkAction = action<
  typeof bookmarkInputSchema,
  Scope,
  { id: string; saved: boolean }
>(
  {
    key: "opportunity.bookmark",
    module: "opportunities",
    policy: async (_viewer, _input, ctx) =>
      ctx.scopeFor("opportunities", "read", { studentContext: true }),
    audit: {
      action: "opportunity.bookmark",
      entityType: "opportunity",
      entityId: ({ result }) => result.id,
      after: ({ result }) => ({ saved: result.saved }),
    },
  },
  bookmarkInputSchema,
  async ({ viewer, input, policy, tx }) => {
    const context = await studentContext(viewer, policy, tx);
    const [row] = await tx
      .select({ id: schema.opportunity.id })
      .from(schema.opportunity)
      .where(
        and(
          eq(schema.opportunity.id, input.id),
          filterPredicate(opportunityFiltersSchema.parse({}), context, new Date()),
        ),
      )
      .limit(1);
    if (!row) throw new NotFoundError("Opportunity not found.");
    if (input.saved)
      await tx
        .insert(schema.opportunityBookmark)
        .values({ studentId: context.studentId, opportunityId: input.id })
        .onConflictDoNothing();
    else
      await tx
        .delete(schema.opportunityBookmark)
        .where(
          and(
            eq(schema.opportunityBookmark.studentId, context.studentId),
            eq(schema.opportunityBookmark.opportunityId, input.id),
          ),
        );
    return input;
  },
);
