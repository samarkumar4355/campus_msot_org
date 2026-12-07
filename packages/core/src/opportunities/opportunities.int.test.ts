import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import { expectPgError, withRollback } from "@campus-msot/db/test-harness";

import { ForbiddenError, NotFoundError, scopeFor, type Viewer } from "../authz";
import { seedAuthzFixtures } from "../authz/testing";
import {
  createOpportunityAction,
  deleteOpportunityAction,
  getAdminOpportunity,
  listAdminOpportunities,
  setOpportunityStatusAction,
  updateOpportunityAction,
} from "./index";
import { validOpportunityFields } from "./input.test";

function deps(db: Executor, viewer: Viewer) {
  return { db, getViewer: () => Promise.resolve(viewer) };
}
describe("manual opportunity scope and targeting", () => {
  it("AC-OPP-02 fixes campus ownership and rejects another campus's draft, updates and deletes", () =>
    withRollback(async (db) => {
      const fixture = await seedAuthzFixtures(db);
      const caG = deps(db, fixture.fixtures.caG.viewer);
      const caJ = deps(db, fixture.fixtures.caJ.viewer);
      const hq = deps(db, fixture.fixtures.sa.viewer);
      const created = await createOpportunityAction(
        { fields: validOpportunityFields, targetCampusIds: [], targetsAll: false },
        caG,
      );
      const [row] = await db
        .select()
        .from(schema.opportunity)
        .where(eq(schema.opportunity.id, created.id));
      expect(row?.ownerCampusId).toBe(fixture.campuses.G.id);
      expect(row?.ownerScope).toBe("campus");
      const targets = await db
        .select()
        .from(schema.opportunityTargetCampus)
        .where(eq(schema.opportunityTargetCampus.opportunityId, created.id));
      expect(targets.map((item) => item.campusId)).toEqual([fixture.campuses.G.id]);
      const scopeJ = await scopeFor(fixture.fixtures.caJ.viewer, "opportunities", "read", { db });
      await expect(getAdminOpportunity(scopeJ, created.id, db)).rejects.toBeInstanceOf(
        NotFoundError,
      );
      await expect(
        updateOpportunityAction(
          {
            id: created.id,
            fields: validOpportunityFields,
            targetCampusIds: [],
            targetsAll: false,
          },
          caJ,
        ),
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(deleteOpportunityAction({ id: created.id }, caJ)).rejects.toBeInstanceOf(
        NotFoundError,
      );
      await expect(
        createOpportunityAction(
          {
            fields: validOpportunityFields,
            targetCampusIds: [fixture.campuses.J.id],
            targetsAll: false,
          },
          caG,
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        createOpportunityAction(
          {
            fields: validOpportunityFields,
            targetCampusIds: [],
            targetsAll: false,
            campusId: fixture.campuses.J.id,
          },
          caG,
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        updateOpportunityAction(
          {
            id: created.id,
            fields: validOpportunityFields,
            targetCampusIds: [fixture.campuses.J.id],
            targetsAll: false,
          },
          caG,
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await setOpportunityStatusAction({ id: created.id, status: "published" }, caG);
      await setOpportunityStatusAction({ id: created.id, status: "archived" }, caG);
      const scopeG = await scopeFor(fixture.fixtures.caG.viewer, "opportunities", "read", { db });
      expect(
        (await listAdminOpportunities(scopeG, db)).some(
          (item) => item.opportunity.id === created.id,
        ),
      ).toBe(true);
      // HQ is view-only: it cannot delete a campus listing; the campus manager can.
      await expect(deleteOpportunityAction({ id: created.id }, hq)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
      await deleteOpportunityAction({ id: created.id }, caG);
      expect(
        (await db.select().from(schema.opportunity).where(eq(schema.opportunity.id, created.id)))
          .length,
      ).toBe(0);
      const audits = await db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.entityId, created.id));
      expect(audits.map((item) => item.action)).toEqual(
        expect.arrayContaining(["opportunity.create", "opportunity.status", "opportunity.delete"]),
      );
    }));

  it("AC-OPP-03 HQ is view-only: it cannot post, retarget or publish opportunities", () =>
    withRollback(async (db) => {
      const fixture = await seedAuthzFixtures(db);
      const hq = deps(db, fixture.fixtures.sa.viewer);
      await expect(
        createOpportunityAction(
          {
            fields: validOpportunityFields,
            targetCampusIds: [fixture.campuses.G.id, fixture.campuses.J.id],
            targetsAll: false,
          },
          hq,
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        createOpportunityAction(
          { fields: validOpportunityFields, targetCampusIds: [], targetsAll: true },
          hq,
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);
      const created = await createOpportunityAction(
        { fields: validOpportunityFields, targetCampusIds: [], targetsAll: false },
        deps(db, fixture.fixtures.caG.viewer),
      );
      await expect(
        setOpportunityStatusAction({ id: created.id, status: "published" }, hq),
      ).rejects.toBeInstanceOf(ForbiddenError);
      const scopeHq = await scopeFor(fixture.fixtures.sa.viewer, "opportunities", "read", { db });
      expect(
        (await listAdminOpportunities(scopeHq, db)).some(
          (item) => item.opportunity.id === created.id,
        ),
      ).toBe(true);
    }));

  it("enforces the manual-only origin and a campus's exact target in PostgreSQL", () =>
    withRollback(async (db) => {
      const fixture = await seedAuthzFixtures(db);
      const actor = fixture.fixtures.sa.userId!;
      await expectPgError(
        db,
        async (tx) => {
          await tx.insert(schema.opportunity).values({
            category: "other",
            title: "DEMO Invalid",
            organiser: "DEMO",
            descriptionMd: "Synthetic",
            applyUrl: "https://example.test",
            deadlineTz: "Asia/Kolkata",
            ownerScope: "global",
            targetsAll: true,
            origin: "imported" as "manual",
            createdBy: actor,
            updatedBy: actor,
          });
        },
        { code: "23514", constraint: "opportunity_origin_check" },
      );
      const [row] = await db
        .insert(schema.opportunity)
        .values({
          category: "other",
          title: "DEMO Missing target",
          organiser: "DEMO",
          descriptionMd: "Synthetic",
          applyUrl: "https://example.test",
          deadlineTz: "Asia/Kolkata",
          ownerScope: "campus",
          ownerCampusId: fixture.campuses.G.id,
          createdBy: actor,
          updatedBy: actor,
        })
        .returning();
      await db
        .insert(schema.opportunityTargetCampus)
        .values({ opportunityId: row!.id, campusId: fixture.campuses.G.id });
      await db.execute(
        sql`SET CONSTRAINTS opportunity_targets_after_row, opportunity_targets_after_target IMMEDIATE`,
      );
      await expectPgError(
        db,
        async (tx) => {
          await tx.execute(
            sql`SET CONSTRAINTS opportunity_targets_after_row, opportunity_targets_after_target DEFERRED`,
          );
          const [invalid] = await tx
            .insert(schema.opportunity)
            .values({
              category: "other",
              title: "DEMO Wrong target",
              organiser: "DEMO",
              descriptionMd: "Synthetic",
              applyUrl: "https://example.test",
              deadlineTz: "Asia/Kolkata",
              ownerScope: "campus",
              ownerCampusId: fixture.campuses.G.id,
              createdBy: actor,
              updatedBy: actor,
            })
            .returning();
          await tx
            .insert(schema.opportunityTargetCampus)
            .values({ opportunityId: invalid!.id, campusId: fixture.campuses.J.id });
          await tx.execute(
            sql`SET CONSTRAINTS opportunity_targets_after_row, opportunity_targets_after_target IMMEDIATE`,
          );
        },
        { code: "P0001" },
      );
    }));
});
