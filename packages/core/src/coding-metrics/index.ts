import { sql } from "drizzle-orm";
import { z } from "zod";

import { getDb, type Executor } from "@campus-msot/db";

import type { JobDefinition } from "../jobs";

const IST_OFFSET_MS = 330 * 60 * 1000;
const weeklySnapshotSchema = z.strictObject({ kind: z.literal("coding_metrics_weekly") });

/** Monday 00:00 Asia/Kolkata for the week containing `now`, represented as UTC. */
export function codingMetricsWeekStart(now: Date): Date {
  const local = new Date(now.getTime() + IST_OFFSET_MS);
  const daysSinceMonday = (local.getUTCDay() + 6) % 7;
  local.setUTCDate(local.getUTCDate() - daysSinceMonday);
  local.setUTCHours(0, 0, 0, 0);
  return new Date(local.getTime() - IST_OFFSET_MS);
}

/** Capture each current metric row once per IST week. The unique key makes retries concurrent-safe. */
export async function captureWeeklyCodingMetrics(
  db: Executor = getDb(),
  now = new Date(),
): Promise<{ readonly capturedAt: Date; readonly inserted: number }> {
  const capturedAt = codingMetricsWeekStart(now);
  const result = await db.execute<{ id: string }>(sql`
    INSERT INTO coding_metrics_history (
      id, student_id, platform, rating, max_rating, rank_title, max_rank_title,
      last_contest_delta, stars, solved_total, solved_easy, solved_medium, solved_hard,
      contests_count, global_rank, streak_current, streak_max, problem_points,
      field_availability, source, verified_by, as_of, captured_at
    )
    SELECT gen_random_uuid(), student_id, platform, rating, max_rating, rank_title, max_rank_title,
      last_contest_delta, stars, solved_total, solved_easy, solved_medium, solved_hard,
      contests_count, global_rank, streak_current, streak_max, problem_points,
      field_availability, source, verified_by, as_of, ${capturedAt}
    FROM coding_metrics_current
    ON CONFLICT (student_id, platform, captured_at) DO NOTHING
    RETURNING id
  `);
  return { capturedAt, inserted: result.rows.length };
}

export const codingMetricsWeeklyJob: JobDefinition<z.output<typeof weeklySnapshotSchema>> = {
  name: "snapshot.coding_metrics.weekly",
  schema: weeklySnapshotSchema,
  singletonKey: () => "snapshot.coding_metrics.weekly",
  schedule: { cron: "0 2 * * 1", data: { kind: "coding_metrics_weekly" } },
  handler: async (_data, context) => {
    const result = await captureWeeklyCodingMetrics(context.db);
    return { capturedAt: result.capturedAt.toISOString(), inserted: result.inserted };
  },
};
