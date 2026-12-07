import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import { withRollback } from "@campus-msot/db/test-harness";

import {
  ANONYMOUS_VIEWER,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  scopeFor,
  type Viewer,
} from "../authz";
import { seedAuthzFixtures } from "../authz/testing";
import { validClubFields } from "./clubs.test";
import {
  createClubAction,
  deleteClubAction,
  getAdminClub,
  getMemberClubBySlug,
  joinClubAction,
  leaveClubAction,
  listMemberClubs,
  updateClubAction,
} from "./index";

function deps(db: Executor, viewer: Viewer) {
  return { db, getViewer: () => Promise.resolve(viewer) };
}

describe("clubs CRUD, membership, and same-campus visibility", () => {
  it("enforces campus-scoped CRUD, same-campus lead validation, and audits", () =>
    withRollback(async (db) => {
      const fixture = await seedAuthzFixtures(db);
      const caG = deps(db, fixture.fixtures.caG.viewer);
      const caJ = deps(db, fixture.fixtures.caJ.viewer);
      const hq = deps(db, fixture.fixtures.sa.viewer);
      const stuG1 = fixture.fixtures.stuG1.viewer;
      const stuJ1 = fixture.fixtures.stuJ1.viewer;

      const created = await createClubAction(
        {
          fields: {
            ...validClubFields,
            slug: "campus-g-robotics",
            leadStudentId: stuG1.student?.id ?? null,
          },
        },
        caG,
      );

      // Cross-campus lead assignment is rejected.
      await expect(
        createClubAction(
          {
            fields: {
              ...validClubFields,
              slug: "bad-cross-lead",
              leadStudentId: stuJ1.student?.id ?? null,
            },
          },
          caG,
        ),
      ).rejects.toBeInstanceOf(ValidationError);

      // Another campus admin receives 404 on read/update/delete.
      const scopeJ = await scopeFor(fixture.fixtures.caJ.viewer, "events_clubs", "read", { db });
      await expect(getAdminClub(scopeJ, created.id, db)).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        updateClubAction({ id: created.id, fields: { ...validClubFields, name: "Hijacked" } }, caJ),
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(deleteClubAction({ id: created.id }, caJ)).rejects.toBeInstanceOf(NotFoundError);

      // HQ can update and delete campus clubs.
      await updateClubAction(
        {
          id: created.id,
          campusId: fixture.campuses.G.id,
          fields: {
            ...validClubFields,
            slug: "campus-g-robotics",
            name: "Campus G Robotics v2",
            leadStudentId: stuG1.student?.id ?? null,
          },
        },
        hq,
      );
      await deleteClubAction({ id: created.id }, caG);

      const audits = await db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.entityType, "club"));
      expect(audits.map((a) => a.action)).toEqual(
        expect.arrayContaining(["club.create", "club.update", "club.delete"]),
      );
    }));

  it("preserves campus membership when HQ attempts to move a populated club", () =>
    withRollback(async (db) => {
      const fixture = await seedAuthzFixtures(db);
      const hq = deps(db, fixture.fixtures.sa.viewer);
      const student = fixture.fixtures.stuG1.viewer;
      const created = await createClubAction(
        { fields: validClubFields },
        deps(db, fixture.fixtures.caG.viewer),
      );
      await joinClubAction({ clubId: created.id }, deps(db, student));

      await expect(
        updateClubAction(
          { id: created.id, campusId: fixture.campuses.J.id, fields: validClubFields },
          hq,
        ),
      ).rejects.toThrow("A club with members cannot move to another campus.");

      const scope = await scopeFor(student, "events_clubs", "read", {
        db,
        studentContext: true,
      });
      const detail = await getMemberClubBySlug(student, scope, validClubFields.slug, db);
      expect(detail?.members.map((member) => member.studentId)).toEqual([student.student?.id]);

      await leaveClubAction({ clubId: created.id }, deps(db, student));
      await updateClubAction(
        { id: created.id, campusId: fixture.campuses.J.id, fields: validClubFields },
        hq,
      );
      const [moved] = await db.select().from(schema.club).where(eq(schema.club.id, created.id));
      expect(moved?.campusId).toBe(fixture.campuses.J.id);
    }));

  it("supports join/leave and hides member lists from other campuses and anonymous users", () =>
    withRollback(async (db) => {
      const fixture = await seedAuthzFixtures(db);
      const caG = deps(db, fixture.fixtures.caG.viewer);
      const stuG1 = fixture.fixtures.stuG1.viewer;
      const stuG2 = fixture.fixtures.stuG2.viewer;
      const stuJ1 = fixture.fixtures.stuJ1.viewer;

      const created = await createClubAction(
        {
          fields: {
            ...validClubFields,
            slug: "kaizen-g",
            name: "Kaizen G",
            leadStudentId: stuG1.student?.id ?? null,
          },
        },
        caG,
      );

      // Same-campus student stuG2 joins and sees lead + members without sensitive fields.
      await joinClubAction({ clubId: created.id }, deps(db, stuG2));

      const stuG2Scope = await scopeFor(stuG2, "events_clubs", "read", {
        db,
        studentContext: true,
      });
      const listG = await listMemberClubs(stuG2, stuG2Scope, db);
      expect(listG.find((c) => c.slug === "kaizen-g")?.memberCount).toBe(2);
      expect(listG.find((c) => c.slug === "kaizen-g")?.isMember).toBe(true);

      const detailG = await getMemberClubBySlug(stuG2, stuG2Scope, "kaizen-g", db);
      expect(detailG?.lead?.studentId).toBe(stuG1.student?.id);
      expect(detailG?.members.map((m) => m.studentId)).toEqual(
        expect.arrayContaining([stuG1.student?.id, stuG2.student?.id]),
      );
      for (const member of detailG?.members ?? []) {
        expect(member).not.toHaveProperty("officialEmail");
        expect(member).not.toHaveProperty("rollNo");
      }

      // Same-campus student leaves.
      await leaveClubAction({ clubId: created.id }, deps(db, stuG2));
      const afterLeave = await getMemberClubBySlug(stuG2, stuG2Scope, "kaizen-g", db);
      expect(afterLeave?.isMember).toBe(false);
      expect(afterLeave?.members).toHaveLength(1);

      // Other-campus student (stuJ1) cannot see campus G club or member list or join it.
      const stuJ1Scope = await scopeFor(stuJ1, "events_clubs", "read", {
        db,
        studentContext: true,
      });
      expect(await getMemberClubBySlug(stuJ1, stuJ1Scope, "kaizen-g", db)).toBeNull();
      await expect(joinClubAction({ clubId: created.id }, deps(db, stuJ1))).rejects.toBeInstanceOf(
        NotFoundError,
      );

      // Anonymous caller cannot access member club list or detail.
      const anonScope = await scopeFor(ANONYMOUS_VIEWER, "public", "read", { db });
      await expect(listMemberClubs(ANONYMOUS_VIEWER, anonScope, db)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
      await expect(
        getMemberClubBySlug(ANONYMOUS_VIEWER, anonScope, "kaizen-g", db),
      ).rejects.toBeInstanceOf(ForbiddenError);
    }));
});
