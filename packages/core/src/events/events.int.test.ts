import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import { withRollback } from "@campus-msot/db/test-harness";

import { ANONYMOUS_VIEWER, ForbiddenError, NotFoundError, scopeFor, type Viewer } from "../authz";
import { seedAuthzFixtures } from "../authz/testing";
import { EVENTS_EXPORT, executeCsvExport, parseExportSearchParams } from "../exports";
import { validEventFields } from "./events.test";
import {
  createEventAction,
  deleteEventAction,
  getAdminEvent,
  getPublicEventBySlug,
  listAdminEvents,
  listMemberEvents,
  listPublicEvents,
  updateEventAction,
} from "./index";

function deps(db: Executor, viewer: Viewer) {
  return { db, getViewer: () => Promise.resolve(viewer) };
}

/**
 * HQ is view-only now, so no action creates an all-campus event; rows from before the change
 * still exist, so tests seed one the same way: a campus event moved to campus_id NULL.
 */
async function toGlobal<T extends { id: string }>(db: Executor, created: T): Promise<T> {
  await db.update(schema.event).set({ campusId: null }).where(eq(schema.event.id, created.id));
  return created;
}

describe("events CRUD, public/member isolation, speaker consent, and CSV export", () => {
  it("enforces campus-scoped CRUD, denies global/cross-campus tampering, and audits mutations", () =>
    withRollback(async (db) => {
      const fixture = await seedAuthzFixtures(db);
      const caG = deps(db, fixture.fixtures.caG.viewer);
      const caJ = deps(db, fixture.fixtures.caJ.viewer);
      const stuG1 = deps(db, fixture.fixtures.stuG1.viewer);
      const hq = deps(db, fixture.fixtures.sa.viewer);

      // Campus admin creates an event on own campus (defaulting to their grant).
      const created = await createEventAction(
        {
          fields: {
            ...validEventFields,
            slug: "ghaziabad-members-hack",
            title: "Ghaziabad Members Hack",
            visibility: "members",
          },
        },
        caG,
      );

      const [row] = await db.select().from(schema.event).where(eq(schema.event.id, created.id));
      expect(row?.campusId).toBe(fixture.campuses.G.id);

      // Campus admin cannot create global or cross-campus events.
      await expect(
        createEventAction(
          { fields: { ...validEventFields, slug: "ca-global-attempt" }, campusId: null },
          caG,
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);

      await expect(
        createEventAction(
          {
            fields: { ...validEventFields, slug: "ca-cross-attempt" },
            campusId: fixture.campuses.J.id,
          },
          caG,
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);

      // Student cannot create events.
      await expect(
        createEventAction(
          { fields: { ...validEventFields, slug: "student-event-attempt" } },
          stuG1,
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);

      await expect(
        updateEventAction(
          { id: created.id, fields: { ...validEventFields, title: "Student edit attempt" } },
          stuG1,
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(deleteEventAction({ id: created.id }, stuG1)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
      const [unchanged] = await db
        .select()
        .from(schema.event)
        .where(eq(schema.event.id, created.id));
      expect(unchanged?.title).toBe("Ghaziabad Members Hack");

      // Another campus's admin gets 404 (NotFoundError) on read, update, and delete.
      const scopeJ = await scopeFor(fixture.fixtures.caJ.viewer, "events_clubs", "read", { db });
      await expect(getAdminEvent(scopeJ, created.id, db)).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        updateEventAction(
          {
            id: created.id,
            fields: { ...validEventFields, slug: "ghaziabad-members-hack", title: "Hijacked" },
          },
          caJ,
        ),
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(deleteEventAction({ id: created.id }, caJ)).rejects.toBeInstanceOf(
        NotFoundError,
      );

      // HQ is view-only: it cannot create events. Campus admin G gets 404 editing a global event.
      await expect(
        createEventAction(
          { fields: { ...validEventFields, slug: "hq-denied" }, campusId: null },
          hq,
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);
      const globalEvent = await createEventAction(
        {
          fields: {
            ...validEventFields,
            slug: "hq-global-webinar",
            title: "HQ Global Webinar",
            visibility: "public",
          },
        },
        caG,
      ).then((created) => toGlobal(db, created));
      await expect(
        updateEventAction(
          {
            id: globalEvent.id,
            fields: { ...validEventFields, slug: "hq-global-webinar", title: "Tampered" },
          },
          caG,
        ),
      ).rejects.toBeInstanceOf(NotFoundError);

      // Update & delete own event + verify audits.
      await updateEventAction(
        {
          id: created.id,
          fields: {
            ...validEventFields,
            slug: "ghaziabad-members-hack",
            title: "Ghaziabad Members Hack v2",
            visibility: "members",
          },
        },
        caG,
      );
      await deleteEventAction({ id: created.id }, caG);

      const audits = await db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.entityType, "event"));
      const actions = audits.map((item) => item.action);
      expect(actions).toContain("event.create");
      expect(actions).toContain("event.update");
      expect(actions).toContain("event.delete");
    }));

  it("AC-PUB-09 & OQ-28: hides members-only events publicly and gates speaker name by consent", () =>
    withRollback(async (db) => {
      const fixture = await seedAuthzFixtures(db);
      const caG = deps(db, fixture.fixtures.caG.viewer);

      await createEventAction(
        {
          fields: {
            ...validEventFields,
            slug: "public-with-consent",
            title: "Public With Consent",
            visibility: "public",
            speakerName: "Consented Speaker",
            speakerConsent: true,
          },
        },
        caG,
      ).then((created) => toGlobal(db, created));
      await createEventAction(
        {
          fields: {
            ...validEventFields,
            slug: "public-without-consent",
            title: "Public Without Consent",
            visibility: "public",
            speakerName: "Private Speaker Name",
            speakerConsent: false,
          },
        },
        caG,
      ).then((created) => toGlobal(db, created));
      await createEventAction(
        {
          fields: {
            ...validEventFields,
            slug: "secret-members-workshop",
            title: "Members Only Workshop",
            visibility: "members",
            speakerName: "Internal Speaker",
            speakerConsent: true,
          },
        },
        caG,
      );

      const publicScope = await scopeFor(ANONYMOUS_VIEWER, "public", "read", { db });
      const listed = await listPublicEvents(publicScope, {}, db);
      const slugs = listed.map((item) => item.slug);
      expect(slugs).toContain("public-with-consent");
      expect(slugs).toContain("public-without-consent");
      expect(slugs).not.toContain("secret-members-workshop");

      const withConsent = listed.find((item) => item.slug === "public-with-consent");
      const withoutConsent = listed.find((item) => item.slug === "public-without-consent");
      expect(withConsent?.speakerName).toBe("Consented Speaker");
      expect(withoutConsent?.speakerName).toBeNull();
      expect(withConsent).not.toHaveProperty("campusId");
      expect(withConsent).not.toHaveProperty("speakerConsent");

      expect(await getPublicEventBySlug(publicScope, "secret-members-workshop", db)).toBeNull();
      const detailWithoutConsent = await getPublicEventBySlug(
        publicScope,
        "public-without-consent",
        db,
      );
      expect(detailWithoutConsent?.speakerName).toBeNull();
    }));

  it("shows own-campus plus global events (upcoming first) to members and scopes CSV export", () =>
    withRollback(async (db) => {
      const fixture = await seedAuthzFixtures(db);
      const caG = deps(db, fixture.fixtures.caG.viewer);
      const caJ = deps(db, fixture.fixtures.caJ.viewer);

      await createEventAction(
        {
          fields: {
            ...validEventFields,
            slug: "past-global-event",
            title: "Past Global Event",
            visibility: "public",
            startsAt: new Date("2025-01-10T10:00:00.000Z"),
            endsAt: new Date("2025-01-10T11:00:00.000Z"),
          },
        },
        caG,
      ).then((created) => toGlobal(db, created));
      await createEventAction(
        {
          fields: {
            ...validEventFields,
            slug: "future-global-event",
            title: "Future Global Event",
            visibility: "members",
            startsAt: new Date("2028-02-10T10:00:00.000Z"),
            endsAt: new Date("2028-02-10T11:00:00.000Z"),
          },
        },
        caG,
      ).then((created) => toGlobal(db, created));
      await createEventAction(
        {
          fields: {
            ...validEventFields,
            slug: "future-campus-g-event",
            title: "Future Campus G Event",
            visibility: "members",
            startsAt: new Date("2028-01-10T10:00:00.000Z"),
            endsAt: new Date("2028-01-10T11:00:00.000Z"),
          },
        },
        caG,
      );
      await createEventAction(
        {
          fields: {
            ...validEventFields,
            slug: "future-campus-j-event",
            title: "Future Campus J Event",
            visibility: "members",
            startsAt: new Date("2028-01-15T10:00:00.000Z"),
            endsAt: new Date("2028-01-15T11:00:00.000Z"),
          },
        },
        caJ,
      );

      const stuGScope = await scopeFor(fixture.fixtures.stuG1.viewer, "events_clubs", "read", {
        db,
        studentContext: true,
      });
      const gEvents = await listMemberEvents(fixture.fixtures.stuG1.viewer, stuGScope, {}, db);
      expect(gEvents.map((e) => e.slug)).toEqual([
        "future-campus-g-event",
        "future-global-event",
        "past-global-event",
      ]);

      const stuJScope = await scopeFor(fixture.fixtures.stuJ1.viewer, "events_clubs", "read", {
        db,
        studentContext: true,
      });
      const jEvents = await listMemberEvents(fixture.fixtures.stuJ1.viewer, stuJScope, {}, db);
      expect(jEvents.map((e) => e.slug)).toEqual([
        "future-campus-j-event",
        "future-global-event",
        "past-global-event",
      ]);

      // Admin list & CSV export scope.
      const adminGScope = await scopeFor(fixture.fixtures.caG.viewer, "events_clubs", "read", {
        db,
      });
      const adminGRows = await listAdminEvents(adminGScope, db);
      expect(adminGRows.map((r) => r.event.slug)).toEqual(["future-campus-g-event"]);

      const parsedExport = parseExportSearchParams(EVENTS_EXPORT.list, new URLSearchParams());
      const csvG = await executeCsvExport(EVENTS_EXPORT, adminGScope, parsedExport, db);
      expect(csvG.rowCount).toBe(1);

      const hqScope = await scopeFor(fixture.fixtures.sa.viewer, "events_clubs", "read", { db });
      const csvHq = await executeCsvExport(EVENTS_EXPORT, hqScope, parsedExport, db);
      expect(csvHq.rowCount).toBe(4);

      await expect(
        executeCsvExport(EVENTS_EXPORT, stuGScope, parsedExport, db),
      ).rejects.toBeInstanceOf(ForbiddenError);
    }));
});
