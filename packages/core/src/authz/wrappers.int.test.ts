/**
 * DB integration tests for `action()`, `routeHandler()`, DS-1 `authz.denied` audit persistence,
 * transaction rollback, and `@campus-msot/core/dal` Scope enforcement.
 */
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { schema } from "@campus-msot/db";
import { makeBatch, makeCampus, makeSection, makeStudent } from "@campus-msot/db/test-fixtures";
import { withRollback } from "@campus-msot/db/test-harness";

import {
  getPublicCampusBySlug,
  getStudentById,
  listActivePublicCampuses,
  listBatches,
  listSections,
  listStudents,
} from "../dal";
import {
  ANONYMOUS_VIEWER,
  ForbiddenError,
  NotFoundError,
  action,
  scopeFor,
  type AuthenticatedViewer,
} from "./index";

describe("DAL + action() + audit integration", () => {
  it("enforces Scope in DAL helpers, projects fields, and throws 404 on cross-campus ID read", () =>
    withRollback(async (tx) => {
      const campusG = await makeCampus(tx, {
        slug: "dal-g",
        name: "Dal G",
        description: "Public G",
        status: "active",
      });
      const campusJ = await makeCampus(tx, {
        slug: "dal-j",
        name: "Dal J",
        status: "active",
      });
      const inactiveCampus = await makeCampus(tx, {
        slug: "dal-inactive",
        name: "Dal Inactive",
        status: "inactive",
      });

      const batchG = await makeBatch(tx, campusG.id, { startYear: 2026 });
      const secG = await makeSection(tx, batchG.id, "A");
      const stuG = await makeStudent(tx, campusG.id, {
        fullName: "DEMO Student G",
        rollNo: "G-001",
        phone: "+919876543210",
        status: "active",
      });
      const stuJ = await makeStudent(tx, campusJ.id, {
        fullName: "DEMO Student J",
        rollNo: "J-001",
        status: "active",
      });

      const caG: AuthenticatedViewer = {
        authenticated: true,
        userId: "01900000-0000-7000-8000-000000000101",
        email: "ca.g@staff.mirai.test",
        name: "CA G",
        emailVerified: true,
        twoFactorEnabled: false,
        session: {
          id: "sess-1",
          createdAt: new Date(),
          lastActiveAt: new Date(),
          reauthAt: null,
        },
        grants: [
          {
            id: "grant-1",
            role: "campus_admin",
            campusId: campusG.id,
            title: "campus_manager",
          },
        ],
      };

      const caScope = await scopeFor(caG, "students", "read", { db: tx });
      const list = await listStudents(caScope, undefined, tx);
      expect(list.rows.map((s) => s.id)).toEqual([stuG.id]);
      expect(list.rows[0]).toHaveProperty("phone", "+919876543210");

      await expect(getStudentById(caScope, stuJ.id, tx)).rejects.toBeInstanceOf(NotFoundError);

      const batches = await listBatches(caScope, tx);
      expect(batches.map((b) => b.id)).toEqual([batchG.id]);
      const sections = await listSections(caScope, { batchId: batchG.id }, tx);
      expect(sections.map((s) => s.id)).toEqual([secG.id]);

      // Public campus queries strip internal settings/status and exclude inactive campuses
      const publicScope = await scopeFor(ANONYMOUS_VIEWER, "campus_public", "read", { db: tx });
      const pubG = await getPublicCampusBySlug(publicScope, "dal-g", tx);
      expect(pubG).toMatchObject({ slug: "dal-g", name: "Dal G", description: "Public G" });
      expect(pubG).not.toHaveProperty("settings");
      expect(pubG).not.toHaveProperty("status");

      expect(await getPublicCampusBySlug(publicScope, inactiveCampus.slug, tx)).toBeNull();
      const pubList = await listActivePublicCampuses(publicScope, tx);
      expect(pubList.some((c) => c.slug === "dal-inactive")).toBe(false);
    }));

  it("writes authz.denied audit rows on DS-1 violations and rolls back failed transactions", () =>
    withRollback(async (tx) => {
      const campusG = await makeCampus(tx, { slug: "act-g", name: "Act G" });
      const campusJ = await makeCampus(tx, { slug: "act-j", name: "Act J" });

      const caG: AuthenticatedViewer = {
        authenticated: true,
        userId: "01900000-0000-7000-8000-000000000201",
        email: "ca.act@staff.mirai.test",
        name: "CA Act",
        emailVerified: true,
        twoFactorEnabled: false,
        session: {
          id: "sess-2",
          createdAt: new Date(),
          lastActiveAt: new Date(),
          reauthAt: null,
        },
        grants: [
          {
            id: "grant-2",
            role: "campus_admin",
            campusId: campusG.id,
            title: "campus_manager",
          },
        ],
      };

      const act = action(
        {
          key: "test.int.students.probe",
          module: "students",
          policy: async (_viewer, input, ctx) => {
            const scope = await ctx.scopeFor("students", "write", {
              ...(input.campusId ? { requestedCampusId: input.campusId } : {}),
            });
            return { scope };
          },
          audit: {
            action: "student.update",
            entityType: "student",
            campusId: () => campusG.id,
          },
        },
        z.object({ campusId: z.string().optional(), fail: z.boolean().optional() }),
        async ({ input, tx: innerTx }) => {
          await makeStudent(innerTx, campusG.id, { fullName: "Created Inside Tx" });
          if (input.fail) throw new Error("abort tx");
          return { ok: true };
        },
        {
          db: tx,
          getViewer: () => Promise.resolve(caG),
        },
      );

      // DS-1 violation -> ForbiddenError + authz.denied persisted
      await expect(act({ campusId: campusJ.id })).rejects.toBeInstanceOf(ForbiddenError);
      const deniedRows = await tx
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, "authz.denied"));
      expect(deniedRows).toHaveLength(1);
      expect(deniedRows[0]?.campusId).toBe(campusG.id);

      // Failed handler inside transaction -> SAVEPOINT rolls back student insert and writes no audit
      await expect(act({ fail: true })).rejects.toThrow("abort tx");
      const rolledBackStudents = await tx
        .select()
        .from(schema.student)
        .where(eq(schema.student.campusId, campusG.id));
      expect(rolledBackStudents).toHaveLength(0);
      const noAuditYet = await tx
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, "student.update"));
      expect(noAuditYet).toHaveLength(0);

      // Success -> audit written
      await expect(act({})).resolves.toEqual({ ok: true });
      const updateRows = await tx
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, "student.update"));
      expect(updateRows).toHaveLength(1);
    }));
});
