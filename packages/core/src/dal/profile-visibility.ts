import { eq, inArray, sql, type SQL } from "drizzle-orm";

import { getDb, schema, type Executor } from "@campus-msot/db";

import {
  FIELD_REGISTRY,
  allowedKeysFor,
  ForbiddenError,
  ValidationError,
  type FieldAudienceCeiling,
  type EntityKey,
  type FieldOverrides,
  type NonAnonymousAudience,
  type Scope,
} from "../authz";
import { getSetting } from "../settings";
import { assertValidScope } from "./index";

export interface ProfileVisibilityChoice {
  readonly fieldKey: string;
  readonly audience: "members" | "campus_admin" | "super_admin";
}

const RANK: Readonly<Record<FieldAudienceCeiling, number>> = {
  anonymous: 0,
  members: 1,
  campus_admin_student: 2,
  campus_admin_staff: 3,
  super_admin: 4,
};

function audience(choice: ProfileVisibilityChoice["audience"]): FieldAudienceCeiling {
  return choice === "campus_admin" ? "campus_admin_student" : choice;
}

function ownId(scope: Scope): string {
  assertValidScope(scope);
  if (!scope.ownStudentId || scope.audience !== "self")
    throw new ForbiddenError("An own-profile scope is required.", "role_forbidden");
  return scope.ownStudentId;
}

export function validateProfileVisibility(choices: readonly ProfileVisibilityChoice[]): void {
  const seen = new Set<string>();
  for (const choice of choices) {
    const def = Object.values(FIELD_REGISTRY)
      .flat()
      .find(
        (entry) => `${entry.entity}.${entry.key}` === choice.fieldKey && entry.entity !== "campus",
      );
    const requested = audience(choice.audience);
    if (
      !def ||
      seen.has(choice.fieldKey) ||
      RANK[requested] < RANK[def.maxAudience] ||
      (RANK[requested] < RANK[def.defaultAudience] && requested !== def.studentOptInAudience)
    ) {
      throw new ValidationError("That sharing choice is not allowed.", [
        {
          path: "fieldVisibility",
          message: `The registry does not allow ${choice.fieldKey} to be shared with ${choice.audience}.`,
        },
      ]);
    }
    seen.add(choice.fieldKey);
  }
}

export async function getHqFieldAudiences(
  db: Executor = getDb(),
): Promise<Readonly<Record<string, NonAnonymousAudience>>> {
  return getSetting(db, "privacy.fieldAudience");
}

export async function getMemberFieldOverrides(
  studentIds: readonly string[],
  db: Executor,
): Promise<ReadonlyMap<string, FieldOverrides>> {
  const [hqAudiences, rows] = await Promise.all([
    getHqFieldAudiences(db),
    studentIds.length > 0
      ? db
          .select()
          .from(schema.fieldVisibilityOverride)
          .where(inArray(schema.fieldVisibilityOverride.studentId, [...studentIds]))
      : Promise.resolve([]),
  ]);
  const byStudent = new Map<string, Record<string, FieldAudienceCeiling>>();
  for (const row of rows) {
    const overrides = byStudent.get(row.studentId) ?? {};
    overrides[row.fieldKey] = audience(row.audience);
    byStudent.set(row.studentId, overrides);
  }
  return new Map(
    studentIds.map((id) => [id, { hqAudiences, studentAudiences: byStudent.get(id) }]),
  );
}

export function memberFieldVisible(
  entity: EntityKey,
  key: string,
  hqAudiences: FieldOverrides["hqAudiences"],
  subjectId: SQL = sql`${schema.student.id}`,
): SQL {
  if (!allowedKeysFor(entity, "members", { hqAudiences }).includes(key)) return sql`false`;
  return sql`NOT EXISTS (
    SELECT 1 FROM field_visibility_override fv
    WHERE fv.student_id = ${subjectId} AND fv.field_key = ${`${entity}.${key}`}
      AND fv.audience IN ('campus_admin', 'super_admin')
  )`;
}

export async function getOwnFieldVisibility(scope: Scope, db: Executor): Promise<FieldOverrides> {
  const rows = await db
    .select()
    .from(schema.fieldVisibilityOverride)
    .where(eq(schema.fieldVisibilityOverride.studentId, ownId(scope)));
  const studentAudiences: Record<string, FieldAudienceCeiling> = {};
  for (const row of rows) studentAudiences[row.fieldKey] = audience(row.audience);
  return { studentAudiences };
}

export async function setOwnFieldVisibility(
  scope: Scope,
  tx: Executor,
  choices: readonly ProfileVisibilityChoice[],
): Promise<void> {
  const studentId = ownId(scope);
  validateProfileVisibility(choices);
  for (const choice of choices) {
    await tx
      .insert(schema.fieldVisibilityOverride)
      .values({ studentId, ...choice })
      .onConflictDoUpdate({
        target: [schema.fieldVisibilityOverride.studentId, schema.fieldVisibilityOverride.fieldKey],
        set: { audience: choice.audience },
      });
  }
}
