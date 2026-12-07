import { describe, expect, it } from "vitest";

import { schema } from "@campus-msot/db";
import { withRollback } from "@campus-msot/db/test-harness";

import { scopeFor } from "../authz";
import { seedAuthzFixtures } from "../authz/testing";
import { executeCsvExport, parseExportSearchParams } from "../exports/define";
import { READINESS_EXPORT } from "../exports/readiness";
import { DEFAULT_SCORING_CONFIG_V1 } from "./config";
import { recomputeStudent } from "./recompute";
import { getStaffStudentReadiness, listReadinessRows, READINESS_LIST } from "./staff-read";

describe("staff readiness scope and export", () => {
  it("limits campus rows and detail, while HQ sees both campuses and the MSOT rank", () =>
    withRollback(async (tx) => {
      const fixture = await seedAuthzFixtures(tx);
      await tx
        .insert(schema.scoringConfigVersion)
        .values({ version: 1, status: "active", config: DEFAULT_SCORING_CONFIG_V1 })
        .onConflictDoNothing({ target: schema.scoringConfigVersion.version });
      await recomputeStudent(fixture.fixtures.stuG1.studentId!, "2026-12-01", tx, false);
      await recomputeStudent(fixture.fixtures.stuJ1.studentId!, "2026-12-01", tx, false);
      const admin = await scopeFor(fixture.fixtures.caG.viewer, "readiness", "read", { db: tx });
      const hq = await scopeFor(fixture.fixtures.sa.viewer, "readiness", "read", { db: tx });
      const adminRows = await listReadinessRows(admin, READINESS_LIST.defaults(), tx);
      const hqRows = await listReadinessRows(hq, READINESS_LIST.defaults(), tx);
      expect(adminRows).toHaveLength(4);
      expect(adminRows.every((row) => row.campusId === fixture.campuses.G.id)).toBe(true);
      expect(adminRows.some((row) => row.studentId === fixture.fixtures.stuJ1.studentId)).toBe(
        false,
      );
      expect(hqRows).toHaveLength(5);
      expect(hqRows.some((row) => row.campusId === fixture.campuses.J.id)).toBe(true);
      const tampered = await listReadinessRows(
        admin,
        {
          ...READINESS_LIST.defaults(),
          filters: { campusId: fixture.campuses.J.id },
        },
        tx,
      );
      expect(tampered).toHaveLength(0);
      expect(JSON.stringify(adminRows)).not.toContain("msotRank");
      const adminDetail = await getStaffStudentReadiness(
        admin,
        fixture.fixtures.stuG1.studentId!,
        tx,
      );
      expect(adminDetail.score?.areas).toHaveLength(7);
      expect(adminDetail).not.toHaveProperty("msotRank");
      await expect(
        getStaffStudentReadiness(admin, fixture.fixtures.stuJ1.studentId!, tx),
      ).rejects.toThrow();
      const hqDetail = await getStaffStudentReadiness(hq, fixture.fixtures.stuJ1.studentId!, tx);
      expect(hqDetail).toHaveProperty("msotRank");
    }));

  it("exports every scoped matching row, independent of list page size, and limits columns by audience", () =>
    withRollback(async (tx) => {
      const fixture = await seedAuthzFixtures(tx);
      await tx
        .insert(schema.scoringConfigVersion)
        .values({ version: 1, status: "active", config: DEFAULT_SCORING_CONFIG_V1 })
        .onConflictDoNothing({ target: schema.scoringConfigVersion.version });
      await recomputeStudent(fixture.fixtures.stuG1.studentId!, "2026-12-01", tx, false);
      await recomputeStudent(fixture.fixtures.stuJ1.studentId!, "2026-12-01", tx, false);
      const admin = await scopeFor(fixture.fixtures.caG.viewer, "readiness", "read", { db: tx });
      const hq = await scopeFor(fixture.fixtures.sa.viewer, "readiness", "read", { db: tx });
      const parsed = parseExportSearchParams(
        READINESS_EXPORT.list,
        new URLSearchParams("pageSize=10"),
      );
      const local = await executeCsvExport(READINESS_EXPORT, admin, parsed, tx);
      expect(local.rowCount).toBe(4);
      expect(local.columns).not.toContain("msotRank");
      const localCsv = await new Response(local.stream).text();
      expect(localCsv).toContain("Mirai Ghaziabad");
      expect(localCsv).not.toContain("Mirai Jaipur");
      const global = await executeCsvExport(READINESS_EXPORT, hq, parsed, tx);
      expect(global.rowCount).toBe(5);
      expect(global.columns).toContain("msotRank");
      const globalCsv = await new Response(global.stream).text();
      expect(globalCsv).toContain("Mirai Jaipur");
      const jaipur = await executeCsvExport(
        READINESS_EXPORT,
        hq,
        parseExportSearchParams(
          READINESS_EXPORT.list,
          new URLSearchParams(`campusId=${fixture.campuses.J.id}`),
        ),
        tx,
      );
      expect(jaipur.rowCount).toBe(1);
      const category = await executeCsvExport(
        READINESS_EXPORT,
        admin,
        parseExportSearchParams(READINESS_EXPORT.list, new URLSearchParams("category=Needs+Work")),
        tx,
      );
      expect(category.rowCount).toBeGreaterThan(0);
      expect(category.rowCount).toBeLessThan(local.rowCount);
    }));
});
