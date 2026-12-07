import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import { withRollback } from "@campus-msot/db/test-harness";

import { NotFoundError, scopeFor } from "../authz";
import { seedAuthzFixtures } from "../authz/testing";
import { getExportList, OPPORTUNITIES_EXPORT } from "../exports";
import { getSetting, setSetting } from "../settings";
import { createOpportunityAction, setOpportunityStatusAction } from "./index";
import { validOpportunityFields } from "./input.test";
import {
  deriveOpportunityLifecycle,
  opportunityLifecycleJob,
  runOpportunityLifecycle,
} from "./lifecycle";
import {
  getStudentOpportunity,
  listSavedOpportunities,
  listStudentOpportunities,
  setOpportunityBookmarkAction,
} from "./student";

// Anchored to the real clock: bookmark checks use new Date(), so a fixed date expires.
const NOW = new Date();
const DAY_MS = 86_400_000;
const at = (days: number) => new Date(NOW.getTime() + days * DAY_MS);

async function insertListing(
  db: Executor,
  actor: string,
  title: string,
  fields: Partial<typeof schema.opportunity.$inferInsert> = {},
) {
  const [row] = await db
    .insert(schema.opportunity)
    .values({
      category: "other",
      title,
      organiser: "DEMO Lifecycle",
      descriptionMd: "Synthetic",
      applyUrl: "https://example.test/apply",
      deadlineTz: "Asia/Kolkata",
      ownerScope: "global",
      targetsAll: true,
      publishStatus: "published",
      createdBy: actor,
      updatedBy: actor,
      ...fields,
    })
    .returning();
  if (!row) throw new Error("Fixture listing insert failed");
  return row;
}

describe("opportunity lifecycle", () => {
  it("schedules one hourly IST singleton", () => {
    expect(opportunityLifecycleJob.name).toBe("opportunity.lifecycle");
    expect(opportunityLifecycleJob.schedule).toEqual({
      cron: "0 * * * *",
      data: { kind: "opportunity_lifecycle" },
    });
    expect(opportunityLifecycleJob.singletonKey({ kind: "opportunity_lifecycle" })).toBe(
      "opportunity.lifecycle",
    );
  });
  it("traces a campus internship from posting and student bookmark through closure and archive; HQ publishes to all", () =>
    withRollback(async (db) => {
      const f = await seedAuthzFixtures(db);
      const campusAdmin = f.fixtures.caG.viewer;
      const student = f.fixtures.stuG1.viewer;
      const studentScope = await scopeFor(student, "opportunities", "read", { db });
      const otherScope = await scopeFor(f.fixtures.stuJ1.viewer, "opportunities", "read", {
        db,
      });
      const deadlineAt = at(3);
      const listing = await createOpportunityAction(
        {
          fields: {
            ...validOpportunityFields,
            title: "DEMO Trace Internship",
            opensAt: at(-1),
            deadlineAt,
          },
          targetCampusIds: [],
          targetsAll: false,
        },
        { db, getViewer: () => Promise.resolve(campusAdmin) },
      );
      await setOpportunityStatusAction(
        { id: listing.id, status: "published" },
        { db, getViewer: () => Promise.resolve(campusAdmin) },
      );
      const filtered = await listStudentOpportunities(
        student,
        studentScope,
        { category: "internship", keyword: "Trace Internship" },
        db,
        NOW,
      );
      expect(filtered.rows.map((row) => row.opportunity.id)).toContain(listing.id);
      expect(
        (await getStudentOpportunity(student, studentScope, listing.id, db, NOW)).opportunity,
      ).toMatchObject({ applyUrl: "https://example.test/apply", ownerCampusId: f.campuses.G.id });
      await expect(
        getStudentOpportunity(f.fixtures.stuJ1.viewer, otherScope, listing.id, db, NOW),
      ).rejects.toBeInstanceOf(NotFoundError);
      await setOpportunityBookmarkAction(
        { id: listing.id, saved: true },
        { db, getViewer: () => Promise.resolve(student) },
      );
      expect(
        (await listSavedOpportunities(student, studentScope, db, NOW)).map(
          (row) => row.opportunity.id,
        ),
      ).toContain(listing.id);
      await runOpportunityLifecycle(db, new Date(deadlineAt.getTime() + 1));
      expect(
        (
          await db.select().from(schema.opportunity).where(eq(schema.opportunity.id, listing.id))
        )[0],
      ).toMatchObject({ publishStatus: "published", lifecycleStatus: "closed" });
      await expect(
        getStudentOpportunity(
          student,
          studentScope,
          listing.id,
          db,
          new Date(deadlineAt.getTime() + 1),
        ),
      ).rejects.toBeInstanceOf(NotFoundError);
      await runOpportunityLifecycle(db, at(17));
      expect(
        (await db.select().from(schema.opportunity).where(eq(schema.opportunity.id, listing.id)))[0]
          ?.publishStatus,
      ).toBe("archived");
      const hq = f.fixtures.sa.viewer;
      const global = await createOpportunityAction(
        {
          fields: { ...validOpportunityFields, title: "DEMO All Campus Internship" },
          targetCampusIds: [],
          targetsAll: true,
        },
        { db, getViewer: () => Promise.resolve(hq) },
      );
      await setOpportunityStatusAction(
        { id: global.id, status: "published" },
        { db, getViewer: () => Promise.resolve(hq) },
      );
      expect(
        (await getStudentOpportunity(student, studentScope, global.id, db, NOW)).opportunity.id,
      ).toBe(global.id);
      expect(
        (await getStudentOpportunity(f.fixtures.stuJ1.viewer, otherScope, global.id, db, NOW))
          .opportunity.id,
      ).toBe(global.id);
    }));
  it("transitions at exact IST boundaries, archives at N days, and flags no-deadline listings after 60 days", () =>
    withRollback(async (db) => {
      const f = await seedAuthzFixtures(db);
      const actor = f.fixtures.sa.userId!;
      const upcoming = await insertListing(db, actor, "DEMO Upcoming", {
        opensAt: new Date(NOW.getTime() + 1),
        deadlineAt: at(20),
      });
      const opensNow = await insertListing(db, actor, "DEMO Opens now", {
        opensAt: NOW,
        deadlineAt: at(20),
      });
      const closingBoundary = await insertListing(db, actor, "DEMO Closing boundary", {
        deadlineAt: at(7),
      });
      const deadlineNow = await insertListing(db, actor, "DEMO Deadline now", { deadlineAt: NOW });
      const justClosed = await insertListing(db, actor, "DEMO Just closed", {
        deadlineAt: new Date(NOW.getTime() - 1),
      });
      const archiveBoundary = await insertListing(db, actor, "DEMO Archive boundary", {
        deadlineAt: at(-14),
      });
      const beforeArchive = await insertListing(db, actor, "DEMO Before archive", {
        deadlineAt: new Date(at(-14).getTime() + 1),
      });
      const reviewBoundary = await insertListing(db, actor, "DEMO Review boundary", {
        deadlineAt: null,
        createdAt: at(-60),
      });
      const beforeReview = await insertListing(db, actor, "DEMO Before review", {
        deadlineAt: null,
        createdAt: new Date(at(-60).getTime() + 1),
      });
      expect(deriveOpportunityLifecycle(new Date(NOW.getTime() + 1), at(20), NOW, 7)).toBe(
        "upcoming",
      );
      expect(deriveOpportunityLifecycle(NOW, at(20), NOW, 7)).toBe("open");
      expect(deriveOpportunityLifecycle(null, at(7), NOW, 7)).toBe("closing_soon");
      expect(deriveOpportunityLifecycle(null, NOW, NOW, 7)).toBe("closing_soon");
      expect(deriveOpportunityLifecycle(null, new Date(NOW.getTime() - 1), NOW, 7)).toBe("closed");
      const first = await runOpportunityLifecycle(db, NOW);
      expect(first.archived).toBe(1);
      expect(first.flaggedForReview).toBe(1);
      const rows = await db.select().from(schema.opportunity);
      const byId = (id: string) => rows.find((row) => row.id === id)!;
      expect(byId(upcoming.id).lifecycleStatus).toBe("upcoming");
      expect(byId(opensNow.id).lifecycleStatus).toBe("open");
      expect(byId(closingBoundary.id).lifecycleStatus).toBe("closing_soon");
      expect(byId(deadlineNow.id).lifecycleStatus).toBe("closing_soon");
      expect(byId(justClosed.id).lifecycleStatus).toBe("closed");
      expect(byId(archiveBoundary.id)).toMatchObject({
        publishStatus: "archived",
        lifecycleStatus: "closed",
      });
      expect(byId(beforeArchive.id).publishStatus).toBe("published");
      expect(byId(reviewBoundary.id).needsReview).toBe(true);
      expect(byId(beforeReview.id).needsReview).toBe(false);
      expect(await runOpportunityLifecycle(db, NOW)).toEqual({
        changed: 0,
        archived: 0,
        flaggedForReview: 0,
      });
      const audits = await db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.entityId, archiveBoundary.id));
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        action: "opportunity.auto_archive",
        actorUserId: null,
        actorRoles: ["opportunity.lifecycle"],
      });
      await setSetting(db, "opportunities.closingSoonDays", 3);
      await setSetting(db, "opportunities.autoArchiveDays", 5);
      expect(await getSetting(db, "opportunities.autoArchiveDays")).toBe(5);
      const configured = await runOpportunityLifecycle(db, NOW);
      expect(configured.archived).toBe(1);
      expect(
        (
          await db
            .select()
            .from(schema.opportunity)
            .where(eq(schema.opportunity.id, beforeArchive.id))
        )[0]?.publishStatus,
      ).toBe("archived");
    }));

  it("exports unpaginated scoped rows and respects HQ campus/status filters", () =>
    withRollback(async (db) => {
      const f = await seedAuthzFixtures(db);
      const actor = f.fixtures.sa.userId!;
      const localG = await insertListing(db, actor, "DEMO G own", {
        ownerScope: "campus",
        ownerCampusId: f.campuses.G.id,
        targetsAll: false,
      });
      await db
        .insert(schema.opportunityTargetCampus)
        .values({ opportunityId: localG.id, campusId: f.campuses.G.id });
      const localJ = await insertListing(db, actor, "DEMO J own", {
        ownerScope: "campus",
        ownerCampusId: f.campuses.J.id,
        targetsAll: false,
      });
      await db
        .insert(schema.opportunityTargetCampus)
        .values({ opportunityId: localJ.id, campusId: f.campuses.J.id });
      await insertListing(db, actor, "DEMO HQ all");
      await insertListing(db, actor, "DEMO HQ draft", { publishStatus: "draft" });
      const registered = getExportList("opportunities");
      expect(registered?.key).toBe(OPPORTUNITIES_EXPORT.key);
      if (!registered) throw new Error("Missing opportunities export");
      const scopeG = await scopeFor(f.fixtures.caG.viewer, "opportunities", "read", { db });
      const scopeJ = await scopeFor(f.fixtures.caJ.viewer, "opportunities", "read", { db });
      const scopeHq = await scopeFor(f.fixtures.sa.viewer, "opportunities", "read", { db });
      const empty = registered.parseParams(new URLSearchParams());
      const g = await registered.runCsvExport(scopeG, empty, db);
      const j = await registered.runCsvExport(scopeJ, empty, db);
      const hq = await registered.runCsvExport(scopeHq, empty, db);
      expect([g.rowCount, j.rowCount, hq.rowCount]).toEqual([2, 2, 4]);
      const gCsv = await new Response(g.stream).text();
      expect(gCsv).toContain("DEMO G own");
      expect(gCsv).toContain("DEMO HQ all");
      expect(gCsv).not.toContain("DEMO J own");
      expect(gCsv).not.toContain("DEMO HQ draft");
      const filtered = registered.parseParams(
        new URLSearchParams({ campusId: f.campuses.G.id, status: "published" }),
      );
      expect((await registered.runCsvExport(scopeHq, filtered, db)).rowCount).toBe(2);
      await expect(registered.runCsvExport(scopeJ, filtered, db)).rejects.toThrow();
    }));
});
