import { and, asc, count, eq, ne, sql } from "drizzle-orm";

import { campusCondition, getDb, schema, type Executor } from "@campus-msot/db";

import {
  action,
  can,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  type PolicyEvalContext,
  type Scope,
  type Viewer,
} from "../authz";
import { auditedRead } from "../authz/read-audit";
import { assertValidScope } from "../dal";
import {
  clubCreateSchema,
  clubDeleteSchema,
  clubMembershipToggleSchema,
  clubUpdateSchema,
  type CLUB_CATEGORIES,
  type CLUB_MEMBER_ROLES,
  type ClubFields,
  type ClubMentorInput,
} from "./input";

export * from "./input";

type ClubRow = typeof schema.club.$inferSelect;

interface ManagePolicy {
  readonly scope: Scope;
  readonly campusId: string | null;
}

interface MutationResult {
  readonly id: string;
  readonly campusId: string;
  readonly before: unknown;
  readonly after: unknown;
}

function staffCampusId(scope: Scope): string | null {
  assertValidScope(scope);
  if (scope.audience === "super_admin") return null;
  if (scope.audience !== "campus_admin_staff" && scope.audience !== "campus_admin_student") {
    throw new ForbiddenError("Staff access required.", "role_forbidden");
  }
  if (scope.campusIds === "all" || scope.campusIds.length !== 1) {
    throw new Error("Invalid campus scope.");
  }
  return scope.campusIds[0];
}

async function managePolicy(
  viewer: Viewer,
  ctx: PolicyEvalContext,
  requestedCampusId?: string,
): Promise<ManagePolicy> {
  const scope = await ctx.scopeFor(
    "events_clubs",
    "write",
    requestedCampusId ? { requestedCampusId } : undefined,
  );
  const campusId = staffCampusId(scope);
  const decision = can(viewer, "events_clubs:manage", campusId ? { campusId } : {});
  if (!decision.allowed) {
    throw new ForbiddenError(decision.message, decision.reason);
  }
  if (campusId !== null && requestedCampusId !== undefined && requestedCampusId !== campusId) {
    throw new ForbiddenError(
      "Requested campus does not match assigned campus grant.",
      "campus_scope_mismatch",
    );
  }
  return { scope, campusId };
}

async function resolveTargetCampus(
  policy: ManagePolicy,
  requestedCampusId: string | undefined,
  db: Executor,
): Promise<string> {
  if (policy.campusId) return policy.campusId;
  if (!requestedCampusId) {
    throw new ValidationError("Select a campus for the club.");
  }
  const [row] = await db
    .select({ id: schema.campus.id })
    .from(schema.campus)
    .where(eq(schema.campus.id, requestedCampusId))
    .limit(1);
  if (!row) {
    throw new NotFoundError("Campus not found.");
  }
  return row.id;
}

async function ensureSlugAvailable(
  campusId: string,
  slug: string,
  excludeId: string | null,
  db: Executor,
): Promise<void> {
  const [existing] = await db
    .select({ id: schema.club.id })
    .from(schema.club)
    .where(and(eq(schema.club.campusId, campusId), eq(schema.club.slug, slug)))
    .limit(1);
  if (existing && existing.id !== excludeId) {
    throw new ValidationError("A club with this slug already exists on this campus.");
  }
}

async function validateLeadStudent(
  leadStudentId: string | null,
  campusId: string,
  db: Executor,
): Promise<void> {
  if (!leadStudentId) return;
  const [studentRow] = await db
    .select({
      id: schema.student.id,
      campusId: schema.student.campusId,
      status: schema.student.status,
    })
    .from(schema.student)
    .where(eq(schema.student.id, leadStudentId))
    .limit(1);
  if (!studentRow || studentRow.campusId !== campusId) {
    throw new ValidationError("Club lead must be a student on the same campus.");
  }
  if (studentRow.status !== "active") {
    throw new ValidationError("Club lead must be an active student.");
  }
}

async function syncLeadMembership(
  clubId: string,
  leadStudentId: string | null,
  tx: Executor,
): Promise<void> {
  await tx
    .update(schema.clubMembership)
    .set({ role: "member" })
    .where(
      leadStudentId
        ? and(
            eq(schema.clubMembership.clubId, clubId),
            eq(schema.clubMembership.role, "lead"),
            ne(schema.clubMembership.studentId, leadStudentId),
          )
        : and(eq(schema.clubMembership.clubId, clubId), eq(schema.clubMembership.role, "lead")),
    );
  if (leadStudentId) {
    await tx
      .insert(schema.clubMembership)
      .values({ clubId, studentId: leadStudentId, role: "lead" })
      .onConflictDoUpdate({
        target: [schema.clubMembership.clubId, schema.clubMembership.studentId],
        set: { role: "lead" },
      });
  }
}

function clubColumns(fields: ClubFields) {
  return {
    slug: fields.slug,
    name: fields.name,
    category: fields.category,
    description: fields.description,
    logoUrl: fields.logoUrl,
    leadStudentId: fields.leadStudentId,
    mentors: fields.mentors.map((m) => ({
      name: m.name,
      ...(m.role && m.role.trim().length > 0 ? { role: m.role.trim() } : {}),
    })),
  };
}

async function loadManagedClub(
  id: string,
  policy: ManagePolicy,
  db: Executor,
  lock = false,
): Promise<ClubRow> {
  const where = policy.campusId
    ? and(eq(schema.club.id, id), eq(schema.club.campusId, policy.campusId))
    : eq(schema.club.id, id);
  const query = db.select().from(schema.club).where(where).limit(1);
  const [row] = lock ? await query.for("update") : await query;
  if (!row) {
    throw new NotFoundError("Club not found.");
  }
  return row;
}

const audit = (name: string) => ({
  action: name,
  entityType: "club",
  entityId: ({ result }: { result: MutationResult }) => result.id,
  campusId: ({ result }: { result: MutationResult }) => result.campusId,
  before: ({ result }: { result: MutationResult }) => result.before,
  after: ({ result }: { result: MutationResult }) => result.after,
});

export const createClubAction = action<typeof clubCreateSchema, ManagePolicy, MutationResult>(
  {
    key: "club.create",
    module: "events_clubs",
    policy: (viewer, input, ctx) => managePolicy(viewer, ctx, input.campusId),
    audit: audit("club.create"),
  },
  clubCreateSchema,
  async ({ viewer, input, policy, tx }) => {
    if (!viewer.authenticated) throw new ForbiddenError();
    const campusId = await resolveTargetCampus(policy, input.campusId, tx);
    await ensureSlugAvailable(campusId, input.fields.slug, null, tx);
    await validateLeadStudent(input.fields.leadStudentId, campusId, tx);

    const [row] = await tx
      .insert(schema.club)
      .values({
        ...clubColumns(input.fields),
        campusId,
        createdBy: viewer.userId,
        updatedBy: viewer.userId,
      })
      .returning();
    if (!row) throw new Error("Club insert returned no row.");
    await syncLeadMembership(row.id, row.leadStudentId, tx);
    return { id: row.id, campusId: row.campusId, before: null, after: row };
  },
);

export const updateClubAction = action<typeof clubUpdateSchema, ManagePolicy, MutationResult>(
  {
    key: "club.update",
    module: "events_clubs",
    policy: (viewer, input, ctx) => managePolicy(viewer, ctx, input.campusId),
    audit: audit("club.update"),
  },
  clubUpdateSchema,
  async ({ viewer, input, policy, tx }) => {
    if (!viewer.authenticated) throw new ForbiddenError();
    const before = await loadManagedClub(input.id, policy, tx, true);
    const campusId = policy.campusId ?? input.campusId ?? before.campusId;
    if (policy.campusId === null && campusId !== before.campusId) {
      await resolveTargetCampus(policy, campusId, tx);
      const [member] = await tx
        .select({ studentId: schema.clubMembership.studentId })
        .from(schema.clubMembership)
        .where(eq(schema.clubMembership.clubId, before.id))
        .limit(1);
      if (member) {
        throw new ValidationError("A club with members cannot move to another campus.");
      }
    }
    await ensureSlugAvailable(campusId, input.fields.slug, input.id, tx);
    await validateLeadStudent(input.fields.leadStudentId, campusId, tx);

    const [after] = await tx
      .update(schema.club)
      .set({
        ...clubColumns(input.fields),
        campusId,
        updatedBy: viewer.userId,
      })
      .where(eq(schema.club.id, input.id))
      .returning();
    if (!after) throw new Error("Club update returned no row.");
    await syncLeadMembership(after.id, after.leadStudentId, tx);
    return { id: input.id, campusId: after.campusId, before, after };
  },
);

export const deleteClubAction = action<typeof clubDeleteSchema, ManagePolicy, MutationResult>(
  {
    key: "club.delete",
    module: "events_clubs",
    policy: (viewer, _input, ctx) => managePolicy(viewer, ctx),
    audit: audit("club.delete"),
  },
  clubDeleteSchema,
  async ({ input, policy, tx }) => {
    const before = await loadManagedClub(input.id, policy, tx, true);
    await tx.delete(schema.club).where(eq(schema.club.id, input.id));
    return { id: input.id, campusId: before.campusId, before, after: null };
  },
);

export async function listAdminClubs(scope: Scope, db: Executor = getDb()) {
  const campusId = staffCampusId(scope);
  const t = schema.club;
  const rows = await db
    .select({
      club: t,
      campusName: schema.campus.name,
      leadName: schema.student.fullName,
      creator: sql<string | null>`creator.name`,
      updater: sql<string | null>`updater.name`,
      memberCount: sql<number>`(SELECT count(*)::int FROM club_membership cm WHERE cm.club_id = ${t.id})`,
    })
    .from(t)
    .innerJoin(schema.campus, eq(schema.campus.id, t.campusId))
    .leftJoin(schema.student, eq(schema.student.id, t.leadStudentId))
    .leftJoin(sql`"user" AS creator`, sql`creator.id = ${t.createdBy}`)
    .leftJoin(sql`"user" AS updater`, sql`updater.id = ${t.updatedBy}`)
    .where(campusId ? eq(t.campusId, campusId) : undefined)
    .orderBy(asc(schema.campus.name), asc(t.name), asc(t.id));

  return rows.map((row) => ({
    ...row,
    creatorName: row.creator ?? "DEMO seed",
    updaterName: row.updater ?? "DEMO seed",
  }));
}

export async function getAdminClub(scope: Scope, id: string, db: Executor = getDb()) {
  return auditedRead(scope, id, db, async () => {
    const campusId = staffCampusId(scope);
    const where = campusId
      ? and(eq(schema.club.id, id), eq(schema.club.campusId, campusId))
      : eq(schema.club.id, id);
    const [row] = await db.select().from(schema.club).where(where).limit(1);
    if (!row) {
      throw new NotFoundError("Club not found.");
    }
    const [creator] = row.createdBy
      ? await db
          .select({ name: schema.user.name })
          .from(schema.user)
          .where(eq(schema.user.id, row.createdBy))
      : [];
    const [updater] = row.updatedBy
      ? await db
          .select({ name: schema.user.name })
          .from(schema.user)
          .where(eq(schema.user.id, row.updatedBy))
      : [];
    return {
      ...row,
      creatorName: creator?.name ?? "DEMO seed",
      updaterName: updater?.name ?? "DEMO seed",
    };
  });
}

export async function listClubCampuses(scope: Scope, db: Executor = getDb()) {
  staffCampusId(scope);
  return db
    .select({ id: schema.campus.id, name: schema.campus.name })
    .from(schema.campus)
    .where(campusCondition(schema.campus.id, scope.campusIds))
    .orderBy(asc(schema.campus.name));
}

export async function listClubCampusStudents(
  scope: Scope,
  campusId: string,
  db: Executor = getDb(),
) {
  const assignedCampusId = staffCampusId(scope);
  if (assignedCampusId && assignedCampusId !== campusId) {
    throw new ForbiddenError(
      "Requested campus is outside the assigned grant.",
      "campus_scope_mismatch",
    );
  }
  return db
    .select({
      id: schema.student.id,
      fullName: schema.student.fullName,
      rollNo: schema.student.rollNo,
    })
    .from(schema.student)
    .where(and(eq(schema.student.campusId, campusId), eq(schema.student.status, "active")))
    .orderBy(asc(schema.student.fullName), asc(schema.student.rollNo));
}

// ---------------------------------------------------------------------------
// Member view & join/leave (same campus only; never anonymous or cross-campus)
// ---------------------------------------------------------------------------

interface StudentClubContext {
  readonly studentId: string;
  readonly campusId: string;
}

function requireMemberClubContext(viewer: Viewer, scope: Scope): StudentClubContext {
  assertValidScope(scope);
  if (
    !viewer.authenticated ||
    !scope.ownStudentId ||
    scope.audience !== "members" ||
    scope.campusIds === "all" ||
    scope.campusIds.length !== 1
  ) {
    throw new ForbiddenError("Active student access required.", "role_forbidden");
  }
  const campusId = scope.campusIds[0];
  const decision = can(viewer, "events_clubs:read", { campusId });
  if (!decision.allowed) {
    throw new ForbiddenError(decision.message, decision.reason);
  }
  return { studentId: scope.ownStudentId, campusId };
}

export interface MemberClubSummary {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly category: (typeof CLUB_CATEGORIES)[number];
  readonly description: string;
  readonly logoUrl: string | null;
  readonly leadName: string | null;
  readonly memberCount: number;
  readonly isMember: boolean;
  readonly myRole: (typeof CLUB_MEMBER_ROLES)[number] | null;
}

export interface ClubMemberRow {
  readonly studentId: string;
  readonly fullName: string;
  readonly role: (typeof CLUB_MEMBER_ROLES)[number];
  readonly joinedAt: Date;
}

export interface MemberClubDetail {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly category: (typeof CLUB_CATEGORIES)[number];
  readonly description: string;
  readonly logoUrl: string | null;
  readonly mentors: readonly ClubMentorInput[];
  readonly lead: { readonly studentId: string; readonly fullName: string } | null;
  readonly members: readonly ClubMemberRow[];
  readonly isMember: boolean;
  readonly myRole: (typeof CLUB_MEMBER_ROLES)[number] | null;
}

export async function listMemberClubs(
  viewer: Viewer,
  scope: Scope,
  db: Executor = getDb(),
): Promise<MemberClubSummary[]> {
  const ctx = requireMemberClubContext(viewer, scope);
  const t = schema.club;
  const rows = await db
    .select({
      club: t,
      leadName: schema.student.fullName,
      memberCount: sql<number>`(SELECT count(*)::int FROM club_membership cm WHERE cm.club_id = ${t.id})`,
      myRole: sql<
        string | null
      >`(SELECT cm.role FROM club_membership cm WHERE cm.club_id = ${t.id} AND cm.student_id = ${ctx.studentId}::uuid LIMIT 1)`,
    })
    .from(t)
    .leftJoin(schema.student, eq(schema.student.id, t.leadStudentId))
    .where(eq(t.campusId, ctx.campusId))
    .orderBy(asc(t.name), asc(t.id));

  return rows.map((row) => ({
    id: row.club.id,
    slug: row.club.slug,
    name: row.club.name,
    category: row.club.category,
    description: row.club.description,
    logoUrl: row.club.logoUrl,
    leadName: row.leadName ?? null,
    memberCount: row.memberCount,
    isMember: row.myRole !== null,
    myRole: (row.myRole as (typeof CLUB_MEMBER_ROLES)[number] | null) ?? null,
  }));
}

/**
 * Load a club detail with lead and member list strictly for members of the same campus.
 * Returns `null` if the club does not exist on the student's campus.
 */
export async function getMemberClubBySlug(
  viewer: Viewer,
  scope: Scope,
  slug: string,
  db: Executor = getDb(),
): Promise<MemberClubDetail | null> {
  return auditedRead(scope, slug, db, async () => {
    const ctx = requireMemberClubContext(viewer, scope);
    const normalized = slug.trim().toLowerCase();
    if (!normalized) return null;

    const [clubRow] = await db
      .select()
      .from(schema.club)
      .where(and(eq(schema.club.campusId, ctx.campusId), eq(schema.club.slug, normalized)))
      .limit(1);
    if (!clubRow) return null;

    const memberRows = await db
      .select({
        studentId: schema.student.id,
        fullName: schema.student.fullName,
        role: schema.clubMembership.role,
        joinedAt: schema.clubMembership.joinedAt,
      })
      .from(schema.clubMembership)
      .innerJoin(schema.student, eq(schema.student.id, schema.clubMembership.studentId))
      .where(
        and(
          eq(schema.clubMembership.clubId, clubRow.id),
          eq(schema.student.campusId, ctx.campusId),
        ),
      )
      .orderBy(
        sql`CASE WHEN ${schema.clubMembership.role} = 'lead' THEN 0 ELSE 1 END ASC`,
        asc(schema.student.fullName),
        asc(schema.student.id),
      );

    let lead: { studentId: string; fullName: string } | null = null;
    if (clubRow.leadStudentId) {
      const [leadStudent] = await db
        .select({ id: schema.student.id, fullName: schema.student.fullName })
        .from(schema.student)
        .where(
          and(
            eq(schema.student.id, clubRow.leadStudentId),
            eq(schema.student.campusId, ctx.campusId),
          ),
        )
        .limit(1);
      if (leadStudent) {
        lead = { studentId: leadStudent.id, fullName: leadStudent.fullName };
      }
    }

    const mine = memberRows.find((m) => m.studentId === ctx.studentId) ?? null;

    return {
      id: clubRow.id,
      slug: clubRow.slug,
      name: clubRow.name,
      category: clubRow.category,
      description: clubRow.description,
      logoUrl: clubRow.logoUrl,
      mentors: clubRow.mentors,
      lead,
      members: memberRows,
      isMember: mine !== null,
      myRole: mine ? mine.role : null,
    };
  });
}

export const joinClubAction = action<
  typeof clubMembershipToggleSchema,
  Scope,
  { clubId: string; campusId: string; studentId: string }
>(
  {
    key: "club.join",
    module: "events_clubs",
    policy: async (_viewer, _input, ctx) =>
      ctx.scopeFor("events_clubs", "read", { studentContext: true }),
    audit: {
      action: "club.join",
      entityType: "club",
      entityId: ({ result }) => result.clubId,
      campusId: ({ result }) => result.campusId,
      after: ({ result }) => ({ studentId: result.studentId, role: "member" }),
    },
  },
  clubMembershipToggleSchema,
  async ({ viewer, input, policy, tx }) => {
    const ctx = requireMemberClubContext(viewer, policy);
    const [clubRow] = await tx
      .select({ id: schema.club.id, campusId: schema.club.campusId })
      .from(schema.club)
      .where(and(eq(schema.club.id, input.clubId), eq(schema.club.campusId, ctx.campusId)))
      .limit(1)
      .for("update");
    if (!clubRow) {
      throw new NotFoundError("Club not found.");
    }
    await tx
      .insert(schema.clubMembership)
      .values({ clubId: clubRow.id, studentId: ctx.studentId, role: "member" })
      .onConflictDoNothing();
    return { clubId: clubRow.id, campusId: clubRow.campusId, studentId: ctx.studentId };
  },
);

export const leaveClubAction = action<
  typeof clubMembershipToggleSchema,
  Scope,
  { clubId: string; campusId: string; studentId: string }
>(
  {
    key: "club.leave",
    module: "events_clubs",
    policy: async (_viewer, _input, ctx) =>
      ctx.scopeFor("events_clubs", "read", { studentContext: true }),
    audit: {
      action: "club.leave",
      entityType: "club",
      entityId: ({ result }) => result.clubId,
      campusId: ({ result }) => result.campusId,
      before: ({ result }) => ({ studentId: result.studentId }),
    },
  },
  clubMembershipToggleSchema,
  async ({ viewer, input, policy, tx }) => {
    const ctx = requireMemberClubContext(viewer, policy);
    const [clubRow] = await tx
      .select({
        id: schema.club.id,
        campusId: schema.club.campusId,
        leadStudentId: schema.club.leadStudentId,
      })
      .from(schema.club)
      .where(and(eq(schema.club.id, input.clubId), eq(schema.club.campusId, ctx.campusId)))
      .limit(1)
      .for("update");
    if (!clubRow) {
      throw new NotFoundError("Club not found.");
    }
    await tx
      .delete(schema.clubMembership)
      .where(
        and(
          eq(schema.clubMembership.clubId, clubRow.id),
          eq(schema.clubMembership.studentId, ctx.studentId),
        ),
      );
    if (clubRow.leadStudentId === ctx.studentId) {
      await tx
        .update(schema.club)
        .set({ leadStudentId: null })
        .where(eq(schema.club.id, clubRow.id));
    }
    return { clubId: clubRow.id, campusId: clubRow.campusId, studentId: ctx.studentId };
  },
);

export async function countClubMembers(clubId: string, db: Executor = getDb()): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(schema.clubMembership)
    .where(eq(schema.clubMembership.clubId, clubId));
  return row?.n ?? 0;
}
