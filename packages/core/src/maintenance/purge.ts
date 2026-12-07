import { and, eq, isNotNull, isNull, lte, ne, or, sql } from "drizzle-orm";
import { z } from "zod";

import { schema, withTransaction, type Executor } from "@campus-msot/db";

import { writeAudit } from "../audit";
import { purgeExpiredExports } from "../exports/worker";
import { getSetting } from "../settings";

import type { JobDefinition } from "../jobs/worker";

const DAY_MS = 86_400_000;
const CONTACT_BATCH_SIZE = 200;
const purgeSchema = z.strictObject({ kind: z.literal("retention") });

export interface PurgeResult {
  readonly activationTokens: number;
  readonly verificationTokens: number;
  readonly sessions: number;
  readonly importRows: number;
  readonly exports: number;
  readonly studentContacts: number;
}

/** Calendar years in UTC; clamp leap-day anniversaries to February's last day. */
export function contactRetentionCutoff(now: Date, years: number): Date {
  if (!Number.isFinite(now.getTime()) || !Number.isInteger(years) || years < 1 || years > 100)
    throw new RangeError("Invalid retention date or years.");
  const result = new Date(now);
  const month = result.getUTCMonth();
  result.setUTCFullYear(result.getUTCFullYear() - years);
  if (result.getUTCMonth() !== month) result.setUTCDate(0);
  return result;
}

async function countDeleted(db: Executor, statement: ReturnType<typeof sql>): Promise<number> {
  const result = await db.execute<{ count: number }>(sql`
    WITH purged AS (${statement} RETURNING 1) SELECT count(*)::integer AS count FROM purged
  `);
  const row = result.rows[0];
  if (!row) throw new Error("Purge count was not returned.");
  return row.count;
}

export async function runMaintenancePurge(db: Executor, now = new Date()): Promise<PurgeResult> {
  return withTransaction(db, async (tx) => {
    const years = await getSetting(tx, "retention.deactivatedContactYears");
    const cutoff = contactRetentionCutoff(now, years);
    const activationTokens = await countDeleted(
      tx,
      sql`
      DELETE FROM ${schema.activationToken} WHERE expires_at <= ${now.toISOString()}::timestamptz
    `,
    );
    const verificationTokens = await countDeleted(
      tx,
      sql`
      DELETE FROM ${schema.verification} WHERE expires_at <= ${now.toISOString()}::timestamptz
    `,
    );
    let sessions = await countDeleted(
      tx,
      sql`
      DELETE FROM ${schema.session} WHERE expires_at <= ${now.toISOString()}::timestamptz
    `,
    );
    const importRows = await countDeleted(
      tx,
      sql`
      DELETE FROM ${schema.importJobRow}
      WHERE created_at < ${new Date(now.getTime() - 30 * DAY_MS).toISOString()}::timestamptz
    `,
    );
    const exports = await purgeExpiredExports(tx, now);
    let studentContacts = 0;
    while (true) {
      const students = await tx
        .select({ id: schema.student.id, userId: schema.student.userId })
        .from(schema.student)
        .where(
          and(
            eq(schema.student.status, "inactive"),
            isNotNull(schema.student.deactivatedAt),
            lte(schema.student.deactivatedAt, cutoff),
            or(
              isNotNull(schema.student.phone),
              ne(
                schema.student.officialEmail,
                sql`'retained-' || ${schema.student.id}::text || '@students.invalid'`,
              ),
              sql`EXISTS (
                SELECT 1 FROM ${schema.user} retained_user
                WHERE retained_user.id = ${schema.student.userId}
                  AND (retained_user.email::text <> 'retained-' || retained_user.id::text || '@accounts.invalid'
                       OR retained_user.image IS NOT NULL)
                  AND NOT (retained_user.status = 'active' AND EXISTS (
                    SELECT 1 FROM ${schema.roleAssignment} retained_grant
                    WHERE retained_grant.user_id = retained_user.id AND retained_grant.revoked_at IS NULL
                  ))
              )`,
            ),
          ),
        )
        .orderBy(schema.student.id)
        .limit(CONTACT_BATCH_SIZE)
        .for("update", { skipLocked: true });
      if (!students.length) break;
      for (const student of students) {
        await tx
          .update(schema.student)
          .set({ officialEmail: `retained-${student.id}@students.invalid`, phone: null })
          .where(eq(schema.student.id, student.id));
        await tx
          .update(schema.studentProfile)
          .set({
            bio: null,
            githubUrl: null,
            linkedinUrl: null,
            resumeUrl: null,
            portfolioUrl: null,
            otherLinks: [],
            shareResumeWithMembers: false,
          })
          .where(eq(schema.studentProfile.studentId, student.id));
        await tx
          .update(schema.externalAccount)
          .set({
            handle: sql`'retained-' || ${schema.externalAccount.id}::text`,
            handleNormalized: sql`'retained-' || ${schema.externalAccount.id}::text`,
            profileUrl: sql`'https://retained.invalid/account/' || ${schema.externalAccount.id}::text`,
            platformUserId: null,
            ownershipVerifiedAt: null,
            active: false,
          })
          .where(eq(schema.externalAccount.studentId, student.id));
        if (student.userId) {
          // A current staff/HQ grant has an independent operational login identity.
          const [grant] = await tx
            .select({ id: schema.roleAssignment.id })
            .from(schema.roleAssignment)
            .innerJoin(
              schema.user,
              and(
                eq(schema.user.id, schema.roleAssignment.userId),
                eq(schema.user.status, "active"),
              ),
            )
            .where(
              and(
                eq(schema.roleAssignment.userId, student.userId),
                isNull(schema.roleAssignment.revokedAt),
              ),
            )
            .limit(1);
          if (!grant) {
            await tx
              .update(schema.user)
              .set({
                email: `retained-${student.userId}@accounts.invalid`,
                image: null,
                status: "disabled",
              })
              .where(eq(schema.user.id, student.userId));
            sessions += await countDeleted(
              tx,
              sql`DELETE FROM ${schema.session} WHERE user_id = ${student.userId}::uuid`,
            );
          }
        }
        studentContacts += 1;
      }
    }
    const result: PurgeResult = {
      activationTokens,
      verificationTokens,
      sessions,
      importRows,
      exports,
      studentContacts,
    };
    await writeAudit(
      {
        actor: { kind: "system", label: "maintenance.purge" },
        action: "maintenance.purge",
        entityType: "retention",
        meta: { ...result, deactivatedContactYears: years },
      },
      tx,
    );
    return result;
  });
}

export const maintenancePurgeJob: JobDefinition<z.output<typeof purgeSchema>> = {
  name: "maintenance.purge",
  schema: purgeSchema,
  singletonKey: () => "retention",
  schedule: { cron: "15 3 * * *", data: { kind: "retention" } },
  handler: async (data, context) => {
    purgeSchema.parse(data);
    return { ...(await runMaintenancePurge(context.db)) };
  },
};
