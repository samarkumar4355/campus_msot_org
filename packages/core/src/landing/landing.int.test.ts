import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import { withRollback } from "@campus-msot/db/test-harness";

import { ANONYMOUS_VIEWER, ForbiddenError, scopeFor, type Viewer } from "../authz";
import { seedAuthzFixtures } from "../authz/testing";
import {
  createLandingCardAction,
  deleteLandingCardAction,
  listAdminLandingCards,
  listPublicLandingCards,
  updateLandingCardAction,
} from "./index";
import { validLandingCardFields } from "./landing.test";

function deps(db: Executor, viewer: Viewer) {
  return { db, getViewer: () => Promise.resolve(viewer) };
}

describe("landing cards HQ CRUD, public rendering, and settings.update audit", () => {
  it("allows HQ CRUD, audits settings.update, denies non-HQ, and returns only active ordered cards", () =>
    withRollback(async (db) => {
      const fixture = await seedAuthzFixtures(db);
      const hq = deps(db, fixture.fixtures.sa.viewer);
      const caG = deps(db, fixture.fixtures.caG.viewer);
      const stuG1 = deps(db, fixture.fixtures.stuG1.viewer);

      await expect(
        createLandingCardAction({ fields: validLandingCardFields }, caG),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        createLandingCardAction({ fields: validLandingCardFields }, stuG1),
      ).rejects.toBeInstanceOf(ForbiddenError);

      const second = await createLandingCardAction(
        {
          fields: {
            ...validLandingCardFields,
            title: "Second Card",
            link: "https://events.mirai.test/showcase",
            order: 2,
            active: true,
          },
        },
        hq,
      );
      await createLandingCardAction(
        {
          fields: {
            ...validLandingCardFields,
            title: "First Card",
            link: "/events",
            order: 1,
            active: true,
          },
        },
        hq,
      );
      const inactive = await createLandingCardAction(
        {
          fields: {
            ...validLandingCardFields,
            title: "Hidden Draft Card",
            order: 0,
            active: false,
          },
        },
        hq,
      );

      const publicScope = await scopeFor(ANONYMOUS_VIEWER, "public", "read", { db });
      const activeCards = await listPublicLandingCards(publicScope, db);
      expect(activeCards.map((c) => c.title)).toEqual(["First Card", "Second Card"]);
      expect(activeCards.some((c) => c.title === "Hidden Draft Card")).toBe(false);

      await updateLandingCardAction(
        {
          id: second.id,
          fields: {
            ...validLandingCardFields,
            title: "Updated Second Card",
            order: 0,
            active: true,
          },
        },
        hq,
      );
      const reordered = await listPublicLandingCards(publicScope, db);
      expect(reordered.map((c) => c.title)).toEqual(["Updated Second Card", "First Card"]);

      await deleteLandingCardAction({ id: inactive.id }, hq);
      const hqScope = await scopeFor(fixture.fixtures.sa.viewer, "settings", "read", { db });
      const adminList = await listAdminLandingCards(hqScope, db);
      expect(adminList).toHaveLength(2);

      const audits = await db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.entityType, "landing_card"));
      expect(audits.length).toBe(5);
      expect(audits.every((row) => row.action === "settings.update")).toBe(true);
    }));
});
