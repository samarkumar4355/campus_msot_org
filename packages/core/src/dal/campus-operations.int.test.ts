import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import {
  makeCampus,
  makeStudent,
  makeExternalAccount,
  makeUser,
} from "@campus-msot/db/test-fixtures";
import { withRollback } from "@campus-msot/db/test-harness";

import { writeAudit } from "../audit";
import { ForbiddenError, getViewer, scopeFor } from "../authz";
import { seedAuthzFixtures } from "../authz/testing";
import { AUDIT_EXPORT, executeCsvExport, parseExportSearchParams } from "../exports";
import { AUDIT_LIST, FOLLOWUP_LIST } from "../list";
import { setSetting } from "../settings";
import { listAuditCampusOptions, listAuditFeed } from "./audit-feed";
import { listFollowup, listCampusTeam } from "./campus-operations";
import { getOverviewActivity, getOverviewFollowup } from "./campus-overview";

async function setup(db: Executor) {
  const world = await seedAuthzFixtures(db);
  const staff = await scopeFor(world.fixtures.caG.viewer, "students", "read", { db });
  const president = await scopeFor(world.fixtures.presG.viewer, "students", "read", { db });
  const hq = await scopeFor(world.fixtures.sa.viewer, "audit", "read", { db });
  return { world, staff, president, hq };
}

describe("campus operational lists", () => {
  it("keeps the activity tile, feed and CSV in the same rolling 30-day campus window", () =>
    withRollback(async (db) => {
      const { world, staff } = await setup(db);
      const before = (await getOverviewActivity(staff, undefined, db)).count;
      const [old, current, remote] = await db
        .insert(schema.auditLog)
        .values([
          {
            campusId: world.campuses.G.id,
            action: "demo.window",
            entityType: "student",
            entityId: "DEMO-OLD-WINDOW",
            at: new Date(Date.now() - 31 * 86400000),
          },
          {
            campusId: world.campuses.G.id,
            action: "demo.window",
            entityType: "student",
            entityId: "DEMO-RECENT-WINDOW",
          },
          {
            campusId: world.campuses.J.id,
            action: "demo.window",
            entityType: "student",
            entityId: "DEMO-REMOTE-WINDOW",
          },
        ])
        .returning();
      const query = AUDIT_LIST.fromSearchParams(new URLSearchParams("recentDays=30"));
      const page = await listAuditFeed(staff, query, db);
      expect(page.total).toBe(before + 1);
      expect(page.rows.map((row) => row.id)).toContain(current!.id);
      expect(page.rows.map((row) => row.id)).not.toContain(old!.id);
      expect(page.rows.map((row) => row.id)).not.toContain(remote!.id);
      expect(page.total).toBe((await getOverviewActivity(staff, undefined, db)).count);
      const prepared = await executeCsvExport(
        AUDIT_EXPORT,
        staff,
        parseExportSearchParams(AUDIT_LIST, new URLSearchParams("recentDays=30")),
        db,
      );
      const csv = await new Response(prepared.stream).text();
      expect(csv).toContain("DEMO-RECENT-WINDOW");
      expect(csv).not.toMatch(/DEMO-(OLD|REMOTE)-WINDOW/u);
      const from = new Date(Date.now() - 40 * 86400000).toISOString().slice(0, 10);
      const expanded = await listAuditFeed(
        staff,
        AUDIT_LIST.fromSearchParams(new URLSearchParams({ recentDays: "30", from })),
        db,
      );
      expect(expanded.rows.map((row) => row.id)).toContain(old!.id);
      expect(expanded.rows.map((row) => row.id)).not.toContain(remote!.id);
    }));
  it("retains real student activity after logout so a recent visitor is not flagged inactive", () =>
    withRollback(async (db) => {
      const { world, staff } = await setup(db);
      const fixture = world.fixtures.stuG1;
      await db
        .update(schema.student)
        .set({ createdAt: new Date(Date.now() - 31 * 86400000) })
        .where(eq(schema.student.id, fixture.studentId!));
      await getViewer({ auth: world.auth, db, headers: fixture.headers });
      await db.delete(schema.session).where(eq(schema.session.userId, fixture.userId!));
      const result = await listFollowup(
        staff,
        { ...FOLLOWUP_LIST.defaults(), filters: { reason: "inactive_30_days" } },
        db,
      );
      expect(result.rows.map((row) => row.id)).not.toContain(fixture.studentId);
    }));
  it("returns all reason types on one row, identifies platforms, and matches the overview", () =>
    withRollback(async (db) => {
      const { world, staff } = await setup(db);
      const student = await makeStudent(db, world.campuses.G.id, {
        status: "active",
        fullName: "DEMO Follow-up",
        createdAt: new Date(Date.now() - 31 * 86400000),
      });
      const stale = await makeExternalAccount(db, student.id, {
        platform: "github",
        createdAt: new Date(Date.now() - 4 * 86400000),
      });
      const failed = await makeExternalAccount(db, student.id, { platform: "codeforces" });
      await db.insert(schema.platformSyncState).values([
        { externalAccountId: stale.id, status: "stale" },
        { externalAccountId: failed.id, status: "fetch_failed" },
      ]);
      // Inactive coding accounts do not satisfy the no-handle check.
      await db
        .update(schema.externalAccount)
        .set({ active: false })
        .where(eq(schema.externalAccount.id, failed.id));
      const activeFailure = await makeExternalAccount(db, student.id, {
        platform: "github",
        active: false,
      });
      await db
        .insert(schema.platformSyncState)
        .values({ externalAccountId: activeFailure.id, status: "fetch_failed" });
      const page = await listFollowup(staff, FOLLOWUP_LIST.defaults(), db);
      const row = page.rows.find((entry) => entry.id === student.id);
      expect(row?.reasons.map((reason) => reason.code)).toEqual([
        "inactive_30_days",
        "incomplete_profile",
        "no_coding_handle",
        "stale_sync",
      ]);
      expect(row?.reasons.every((reason) => reason.nextStep.length > 10)).toBe(true);
      expect(page.rows.filter((entry) => entry.id === student.id)).toHaveLength(1);
      expect(page.total).toBe((await getOverviewFollowup(staff, undefined, db)).count);
      await db
        .update(schema.externalAccount)
        .set({ active: true })
        .where(eq(schema.externalAccount.id, failed.id));
      const refreshed = await listFollowup(
        staff,
        { ...FOLLOWUP_LIST.defaults(), filters: { reason: "failed_sync" } },
        db,
      );
      expect(refreshed.rows.find((entry) => entry.id === student.id)?.reasons).toContainEqual(
        expect.objectContaining({ code: "failed_sync", detail: "codeforces" }),
      );
    }));

  it("filters and paginates scoped rows without counting another campus; rejects member and forged-campus reads", () =>
    withRollback(async (db) => {
      const { world, staff, hq } = await setup(db);
      await db
        .update(schema.studentProfile)
        .set({ resumeUrl: null })
        .where(eq(schema.studentProfile.studentId, world.fixtures.stuG1.studentId!));
      const q = FOLLOWUP_LIST.defaults();
      const page = await listFollowup(staff, { ...q, pageSize: 1 }, db);
      expect(page.rows).toHaveLength(1);
      expect(page.rows.every((row) => row.campusId === world.campuses.G.id)).toBe(true);
      expect((await listFollowup(staff, { ...q, page: 100 }, db)).total).toBe(page.total);
      expect(
        (await listFollowup(staff, { ...q, filters: { batchId: world.batches.J1.id } }, db)).total,
      ).toBe(0);
      expect(
        (await listFollowup(hq, { ...q, filters: { campusId: world.campuses.G.id } }, db)).total,
      ).toBe(page.total);
      await expect(
        listFollowup(staff, { ...q, filters: { campusId: world.campuses.J.id } }, db),
      ).rejects.toBeInstanceOf(ForbiddenError);
      const member = await scopeFor(world.fixtures.stuG1.viewer, "directory", "read", { db });
      await expect(listFollowup(member, q, db)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(listCampusTeam(member, undefined, db)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(listAuditFeed(member, AUDIT_LIST.defaults(), db)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    }));

  it("keeps active grants local and preserves login/activity after session revocation", () =>
    withRollback(async (db) => {
      const { world, staff } = await setup(db);
      const actor = world.fixtures.caG;
      await getViewer({ auth: world.auth, db, headers: actor.headers });
      await db.delete(schema.session).where(eq(schema.session.userId, actor.userId!));
      const rows = await listCampusTeam(staff, undefined, db);
      const self = rows.find((row) => row.name === "Matrix Campus Admin G");
      expect(self).toBeDefined();
      expect(self?.lastLogin).toEqual(expect.any(String));
      expect(self?.lastActivity).toEqual(expect.any(String));
      expect(rows.map((row) => row.name)).not.toContain("Matrix Campus Admin J");
      const inactive = await makeUser(db, { name: "DEMO revoked admin" });
      await db.insert(schema.roleAssignment).values({
        userId: inactive.id,
        role: "campus_admin",
        title: "other",
        campusId: world.campuses.G.id,
        grantedAt: new Date(Date.now() - 86400000),
        revokedAt: new Date(),
      });
      expect((await listCampusTeam(staff, undefined, db)).map((row) => row.name)).not.toContain(
        inactive.name,
      );
      await expect(listCampusTeam(staff, world.campuses.J.id, db)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    }));

  it("projects campus audit HTML/CSV safely while HQ sees all campuses, academic diffs and filter combinations", () =>
    withRollback(async (db) => {
      const { world, staff, president, hq } = await setup(db);
      const studentId = world.fixtures.stuG1.studentId!;
      const actor = { kind: "user" as const, userId: world.fixtures.caG.userId! };
      const normal = await writeAudit(
        {
          actor,
          action: "student.update",
          entityType: "student",
          entityId: studentId,
          campusId: world.campuses.G.id,
          before: { fullName: "DEMO Old", phone: "PRIVATE-PHONE" },
          after: {
            fullName: "DEMO New",
            status: "active",
            privateNote: "PRIVATE-NOTE",
            attendancePct: "PRIVATE-ATTENDANCE",
          },
          meta: { private: "PRIVATE-META" },
        },
        db,
      );
      const academic = await writeAudit(
        {
          actor,
          action: "academic.update",
          entityType: "academic_cell",
          entityId: studentId,
          campusId: world.campuses.G.id,
          before: { value: "8.77" },
          after: { value: "9.11" },
        },
        db,
      );
      const remote = await writeAudit(
        {
          actor,
          action: "student.update",
          entityType: "student",
          campusId: world.campuses.J.id,
          after: { fullName: "DEMO REMOTE SECRET" },
        },
        db,
      );
      const global = await writeAudit(
        {
          actor: { kind: "system", label: "system:demo" },
          action: "settings.update",
          entityType: "setting",
          after: { key: "demo" },
        },
        db,
      );
      for (const scope of [staff, president]) {
        const result = await listAuditFeed(scope, AUDIT_LIST.defaults(), db);
        expect(result.rows.map((row) => row.id)).toEqual(
          expect.arrayContaining([normal.id, academic.id]),
        );
        expect(result.rows.map((row) => row.id)).not.toContain(remote.id);
        expect(result.rows.map((row) => row.id)).not.toContain(global.id);
        expect(result.rows.find((row) => row.id === normal.id)?.after).toEqual({
          fullName: "DEMO New",
          status: "active",
        });
        expect(result.rows.find((row) => row.id === academic.id)).toMatchObject({
          before: null,
          after: null,
          redacted: true,
        });
        expect(JSON.stringify(result)).not.toMatch(
          /PRIVATE-|8\.77|9\.11|DEMO REMOTE SECRET|metadata/u,
        );
        const csv = await executeCsvExport(
          AUDIT_EXPORT,
          scope,
          parseExportSearchParams(AUDIT_LIST, new URLSearchParams()),
          db,
        );
        expect(await new Response(csv.stream).text()).not.toMatch(
          /PRIVATE-|8\.77|9\.11|DEMO REMOTE SECRET/u,
        );
      }
      const all = await listAuditFeed(hq, AUDIT_LIST.defaults(), db);
      expect(all.rows.map((row) => row.id)).toEqual(
        expect.arrayContaining([normal.id, academic.id, remote.id, global.id]),
      );
      expect(all.rows.find((row) => row.id === academic.id)?.after).toEqual({ value: "9.11" });
      const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());
      const filtered = await listAuditFeed(
        hq,
        {
          ...AUDIT_LIST.defaults(),
          filters: {
            campusId: world.campuses.G.id,
            actor: actor.userId,
            action: "academic.update",
            entity: studentId,
            from: today,
            to: today,
          },
        },
        db,
      );
      expect(filtered.rows.map((row) => row.id)).toEqual([academic.id]);
      expect(
        (
          await listAuditFeed(
            hq,
            { ...AUDIT_LIST.defaults(), filters: { actor: "system:demo" } },
            db,
          )
        ).rows.map((row) => row.id),
      ).toContain(global.id);
      await expect(
        listAuditFeed(
          staff,
          { ...AUDIT_LIST.defaults(), filters: { campusId: world.campuses.J.id } },
          db,
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);
      const untouched = await db
        .select()
        .from(schema.auditLog)
        .where(
          and(
            eq(schema.auditLog.id, academic.id),
            eq(schema.auditLog.campusId, world.campuses.G.id),
          ),
        );
      expect(untouched[0]?.after).toEqual({ value: "9.11" });
      await expect(
        db.execute(sql`UPDATE audit_log SET action = 'tampered' WHERE id = ${academic.id}`),
      ).rejects.toMatchObject({ cause: { code: "42501" } });
    }));

  it("handles empty campuses, unrecorded team timestamps, and strict export filter validation", () =>
    withRollback(async (db) => {
      const { hq, staff } = await setup(db);
      const empty = await makeCampus(db);
      expect(
        (
          await listFollowup(
            hq,
            { ...FOLLOWUP_LIST.defaults(), filters: { campusId: empty.id } },
            db,
          )
        ).rows,
      ).toEqual([]);
      expect(await listCampusTeam(hq, empty.id, db)).toEqual([]);
      const neverLoggedIn = await makeUser(db, { name: "DEMO Not yet signed in" });
      await db.insert(schema.roleAssignment).values({
        userId: neverLoggedIn.id,
        role: "campus_admin",
        campusId: empty.id,
        title: "other",
      });
      expect((await listCampusTeam(hq, empty.id, db))[0]).toMatchObject({
        lastLogin: null,
        lastActivity: null,
      });
      const archived = await makeCampus(db, { status: "archived" });
      expect(
        (await listAuditCampusOptions(hq, db)).find((option) => option.id === archived.id)?.label,
      ).toContain("Archived");
      await expect(listAuditCampusOptions(staff, db)).rejects.toBeInstanceOf(ForbiddenError);
      expect(
        (await listAuditFeed(hq, { ...AUDIT_LIST.defaults(), filters: { campusId: empty.id } }, db))
          .total,
      ).toBe(0);
      expect(() => parseExportSearchParams(AUDIT_LIST, new URLSearchParams("from=bad"))).toThrow();
      await expect(
        listAuditFeed(
          hq,
          { ...AUDIT_LIST.defaults(), filters: { from: "2026-12-04", to: "2026-12-03" } },
          db,
        ),
      ).rejects.toThrow("Start date");
    }));

  it("uses inclusive IST days with an exclusive following midnight in audit date filters", () =>
    withRollback(async (db) => {
      const { world, hq } = await setup(db);
      const timestamps = [
        "2026-12-02T18:29:59Z",
        "2026-12-02T18:30:00Z",
        "2026-12-03T18:29:59Z",
        "2026-12-03T18:30:00Z",
      ];
      const inserted = await db
        .insert(schema.auditLog)
        .values(
          timestamps.map((at) => ({
            at: new Date(at),
            action: "demo.ist_boundary",
            entityType: "demo",
            campusId: world.campuses.G.id,
          })),
        )
        .returning();
      const result = await listAuditFeed(
        hq,
        {
          ...AUDIT_LIST.defaults(),
          filters: { action: "demo.ist_boundary", from: "2026-12-03", to: "2026-12-03" },
        },
        db,
      );
      expect(result.rows.map((row) => row.id).sort()).toEqual(
        [inserted[1]!.id, inserted[2]!.id].sort(),
      );
    }));

  it("does not expose or search names narrowed by the student or HQ", () =>
    withRollback(async (db) => {
      const { world, staff } = await setup(db);
      const id = world.fixtures.stuG1.studentId!;
      await db
        .update(schema.student)
        .set({ fullName: "DEMO Private Followup Name" })
        .where(eq(schema.student.id, id));
      await db
        .update(schema.studentProfile)
        .set({ resumeUrl: null })
        .where(eq(schema.studentProfile.studentId, id));
      await db
        .insert(schema.fieldVisibilityOverride)
        .values({ studentId: id, fieldKey: "student.fullName", audience: "super_admin" });
      expect(
        (await listFollowup(staff, FOLLOWUP_LIST.defaults(), db)).rows.find((row) => row.id === id)
          ?.fullName,
      ).toBeNull();
      expect(
        (
          await listFollowup(
            staff,
            { ...FOLLOWUP_LIST.defaults(), filters: { q: "DEMO Private Followup Name" } },
            db,
          )
        ).total,
      ).toBe(0);
      await db
        .delete(schema.fieldVisibilityOverride)
        .where(eq(schema.fieldVisibilityOverride.studentId, id));
      await setSetting(db, "privacy.fieldAudience", { "student.fullName": "super_admin" });
      expect(
        (
          await listFollowup(
            staff,
            { ...FOLLOWUP_LIST.defaults(), filters: { q: "DEMO Private Followup Name" } },
            db,
          )
        ).total,
      ).toBe(0);
    }));
});
