import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema } from "@campus-msot/db";
import { withRollback } from "@campus-msot/db/test-harness";

import { seedAuthzFixtures } from "../authz/testing";
import { captureWeeklyCodingMetrics, codingMetricsWeekStart } from "./index";

describe("weekly coding metrics history", () => {
  it("uses the IST week boundary and is idempotent per student, platform and week", () =>
    withRollback(async (db) => {
      const { fixtures } = await seedAuthzFixtures(db);
      const studentId = fixtures.stuG1.studentId!;
      await db.insert(schema.codingMetricsCurrent).values({
        studentId,
        platform: "codeforces",
        rating: 1510,
        source: "api",
        asOf: new Date("2026-11-29T12:00:00.000Z"),
      });

      const now = new Date("2026-11-30T01:00:00.000Z");
      expect(codingMetricsWeekStart(now).toISOString()).toBe("2026-11-29T18:30:00.000Z");
      const first = await captureWeeklyCodingMetrics(db, now);
      const retry = await captureWeeklyCodingMetrics(db, now);
      expect(first.inserted + retry.inserted).toBe(1);

      await db
        .update(schema.codingMetricsCurrent)
        .set({ rating: 1620, asOf: new Date("2026-12-06T12:00:00.000Z") })
        .where(
          and(
            eq(schema.codingMetricsCurrent.studentId, studentId),
            eq(schema.codingMetricsCurrent.platform, "codeforces"),
          ),
        );
      const nextWeek = await captureWeeklyCodingMetrics(db, new Date("2026-12-07T01:00:00.000Z"));
      expect(nextWeek.inserted).toBe(1);
      const history = await db
        .select({ rating: schema.codingMetricsHistory.rating })
        .from(schema.codingMetricsHistory)
        .where(
          and(
            eq(schema.codingMetricsHistory.studentId, studentId),
            eq(schema.codingMetricsHistory.platform, "codeforces"),
          ),
        );
      expect(history.map((row) => row.rating).sort()).toEqual([1510, 1620]);
    }));
});
