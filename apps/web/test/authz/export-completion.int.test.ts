import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  type AuthenticatedViewer,
  type RouteHandlerDeps,
  type Viewer,
} from "@campus-msot/core/authz";
import {
  makeUser,
  schema,
  seedAuthzFixtures,
  withAuthzRollback,
  type Executor,
  type Transaction,
} from "@campus-msot/core/authz/testing";
import { consumeOwnExportQuota, getExportList } from "@campus-msot/core/exports";
import { submitNewWork, type WorkContent } from "@campus-msot/core/work";

import { handlePostExportPdf } from "@/lib/api-export-pdf";
import { handleGetExportCsv } from "@/lib/api-exports";
import { handlePostOwnExport } from "@/lib/api-own-export";

const origin = "http://localhost:3100";
function authenticated(viewer: Viewer): AuthenticatedViewer {
  if (!viewer.authenticated) throw new Error("Expected authenticated fixture.");
  return viewer;
}
function deps(db: Executor, viewer: Viewer): RouteHandlerDeps {
  return {
    db,
    getViewer: () => Promise.resolve(viewer),
    withTransaction: (fn) => fn(db as Transaction),
  };
}
function request(path: string, body?: unknown): Request {
  return new Request(
    `${origin}${path}`,
    body === undefined
      ? undefined
      : {
          method: "POST",
          headers: { origin, "content-type": "application/json" },
          body: JSON.stringify(body),
        },
  );
}

describe("Export completion privacy and fresh authentication", () => {
  it("own JSON/CSV include only the subject, preserve public review feedback, exclude private notes and share a three-download quota", () =>
    withAuthzRollback(async (db) => {
      const world = await seedAuthzFixtures(db);
      const owner = authenticated(world.fixtures.stuG1.viewer);
      const other = authenticated(world.fixtures.stuJ1.viewer);
      const subjectId = world.fixtures.stuG1.studentId!;
      await db
        .update(schema.student)
        .set({ fullName: "DEMO SUBJECT ONLY" })
        .where(eq(schema.student.id, subjectId));
      await db
        .update(schema.student)
        .set({ fullName: "FORBIDDEN OTHER SUBJECT" })
        .where(eq(schema.student.id, world.fixtures.stuJ1.studentId!));
      await db
        .update(schema.studentProfile)
        .set({ bio: '=HYPERLINK("https://example.test")' })
        .where(eq(schema.studentProfile.studentId, subjectId));
      const [sgpaSession] = await db
        .insert(schema.academicSession)
        .values({ label: "DEMO own-data SGPA", startsOn: "2026-01-01", endsOn: "2026-12-31" })
        .returning();
      await db.insert(schema.semesterResult).values({
        studentId: subjectId,
        sessionId: sgpaSession!.id,
        semesterNo: 1,
        sgpa: "8.75",
        updatedBy: world.fixtures.sa.userId!,
      });
      const content: WorkContent = {
        kind: "project",
        title: "DEMO OWN PROJECT",
        details: {
          shortDesc: "DEMO",
          longDesc: "DEMO deployment",
          category: "personal",
          role: "Author",
          techTags: ["TypeScript"],
          liveUrl: "https://example.test/app",
          hasRealUsers: false,
          team: [],
        },
      };
      const item = await submitNewWork(content, { db, getViewer: () => Promise.resolve(owner) });
      // A review row from before approvals were removed: the export still hides its private note.
      // The database only accepts a review of a submitted ("pending") version, as before.
      await db
        .update(schema.workItem)
        .set({ status: "pending" })
        .where(eq(schema.workItem.id, item.id));
      await db.insert(schema.workReview).values({
        workItemId: item.id,
        itemVersion: item.version,
        reviewerUserId: world.fixtures.caG.userId!,
        decision: "verified",
        mentorRating: 4,
        liveLinkOk: true,
        realUsersConfirmed: false,
        privateNote: "PRIVATE_REVIEW_SENTINEL",
      });
      await db
        .update(schema.workItem)
        .set({ status: "verified" })
        .where(eq(schema.workItem.id, item.id));
      const privateReviews = await db
        .select({ note: schema.workReview.privateNote })
        .from(schema.workReview)
        .where(eq(schema.workReview.workItemId, item.id));
      expect(privateReviews[0]?.note).toBe("PRIVATE_REVIEW_SENTINEL");
      await submitNewWork(
        { ...content, title: "FORBIDDEN OTHER PROJECT" },
        { db, getViewer: () => Promise.resolve(other) },
      );
      const runtime = deps(db, owner);
      const json = await handlePostOwnExport(
        request("/api/v1/me/export", { format: "json" }),
        runtime,
      );
      expect(json.status).toBe(200);
      expect(json.headers.get("cache-control")).toBe("private, no-store");
      const body: unknown = await json.json();
      expect(body).toHaveProperty("profile.id", subjectId);
      expect(body).toHaveProperty("profile.fullName", "DEMO SUBJECT ONLY");
      expect(body).toHaveProperty("academics.record.semesters.0.sgpa", "8.75");
      expect(body).toHaveProperty("work.reviews.0.mentorRating", 4);
      const serialized = JSON.stringify(body);
      expect(serialized).toContain("DEMO OWN PROJECT");
      for (const forbidden of [
        "PRIVATE_REVIEW_SENTINEL",
        "FORBIDDEN OTHER SUBJECT",
        "FORBIDDEN OTHER PROJECT",
        other.userId,
        world.fixtures.stuJ1.studentId!,
        "privateNote",
        "reviewerUserId",
        "passwordHash",
        "accessToken",
        "msotRank",
        "campusRank",
      ])
        expect(serialized).not.toContain(forbidden);
      for (const family of ["links", "work", "metrics", "readiness", "academics"])
        expect(body).toHaveProperty(family);
      const csv = await handlePostOwnExport(
        request("/api/v1/me/export", { format: "csv" }),
        runtime,
      );
      expect(csv.status).toBe(200);
      const bytes = new Uint8Array(await csv.arrayBuffer());
      expect([...bytes.slice(0, 3)]).toEqual([239, 187, 191]);
      const text = new TextDecoder().decode(bytes);
      expect(text).toContain("section,record,field,value");
      expect(text).toContain("'=HYPERLINK");
      expect(text).toContain("DEMO OWN PROJECT");
      expect(text).not.toContain("PRIVATE_REVIEW_SENTINEL");
      expect(
        (await handlePostOwnExport(request("/api/v1/me/export", { format: "json" }), runtime))
          .status,
      ).toBe(200);
      const limited = await handlePostOwnExport(
        request("/api/v1/me/export", { format: "csv" }),
        runtime,
      );
      expect(limited.status).toBe(429);
      expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
      expect(
        (
          await handlePostOwnExport(
            request("/api/v1/me/export", { format: "json" }),
            deps(db, other),
          )
        ).status,
      ).toBe(200);
      const audits = await db
        .select({ meta: schema.auditLog.meta })
        .from(schema.auditLog)
        .where(
          and(
            eq(schema.auditLog.action, "export.own_data"),
            eq(schema.auditLog.actorUserId, owner.userId),
          ),
        );
      expect(audits.map((row) => row.meta)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            format: "json",
            contains_sensitive: true,
            outcome: "downloaded",
          }),
          expect.objectContaining({
            format: "csv",
            contains_sensitive: true,
            outcome: "downloaded",
          }),
          expect.objectContaining({ outcome: "rate_limited", row_count: 0 }),
        ]),
      );
      expect(
        (
          await handlePostOwnExport(
            request("/api/v1/me/export", {
              format: "json",
              studentId: world.fixtures.stuJ1.studentId,
            }),
            runtime,
          )
        ).status,
      ).toBe(422);
    }));

  it("sensitive CSV/PDF and own-data exports require recent auth; non-sensitive selections work and re-auth restores access", () =>
    withAuthzRollback(async (db) => {
      const world = await seedAuthzFixtures(db);
      const admin = authenticated(world.fixtures.caG.viewer);
      const stale: AuthenticatedViewer = {
        ...admin,
        session: {
          ...admin.session,
          createdAt: new Date(Date.now() - 16 * 60_000),
          reauthAt: null,
        },
      };
      const runtime = deps(db, stale);
      const sensitive = await handleGetExportCsv(
        request("/api/v1/exports/students.csv?columns=officialEmail"),
        runtime,
      );
      expect(sensitive.status).toBe(403);
      expect(await sensitive.json()).toHaveProperty("error.code", "FRESH_AUTH_REQUIRED");
      expect(
        (
          await handleGetExportCsv(
            request("/api/v1/exports/students.csv?columns=fullName"),
            runtime,
          )
        ).status,
      ).toBe(200);
      expect(
        (
          await handlePostExportPdf(
            request("/api/v1/exports/students/pdf", { columns: ["officialEmail"] }),
            runtime,
          )
        ).status,
      ).toBe(403);
      expect(
        (
          await handlePostExportPdf(
            request("/api/v1/exports/students/pdf", { columns: ["fullName"] }),
            runtime,
          )
        ).status,
      ).toBe(202);
      const owner = authenticated(world.fixtures.stuG1.viewer);
      const oldOwner = {
        ...owner,
        session: {
          ...owner.session,
          createdAt: new Date(Date.now() - 16 * 60_000),
          reauthAt: null,
        },
      };
      expect(
        (
          await handlePostOwnExport(
            request("/api/v1/me/export", { format: "json" }),
            deps(db, oldOwner),
          )
        ).status,
      ).toBe(403);
      expect((await consumeOwnExportQuota(owner.userId, db)).remaining).toBe(2);
      const reauthed = { ...stale, session: { ...stale.session, reauthAt: new Date() } };
      const fresh = await handleGetExportCsv(
        request("/api/v1/exports/students.csv?columns=officialEmail"),
        deps(db, reauthed),
      );
      expect(fresh.status).toBe(200);
      expect(
        (
          await handlePostExportPdf(
            request("/api/v1/exports/students/pdf", { columns: ["officialEmail"] }),
            deps(db, reauthed),
          )
        ).status,
      ).toBe(202);
      const audits = await db
        .select({ meta: schema.auditLog.meta })
        .from(schema.auditLog)
        .where(
          and(
            eq(schema.auditLog.action, "export.csv"),
            eq(schema.auditLog.actorUserId, admin.userId),
          ),
        );
      expect(audits.map((row) => row.meta)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            format: "csv",
            contains_sensitive: false,
            columns: ["fullName"],
          }),
          expect.objectContaining({
            format: "csv",
            contains_sensitive: true,
            columns: ["officialEmail"],
          }),
        ]),
      );
    }));

  it("resets the shared quota at exactly midnight IST", () =>
    withAuthzRollback(async (db) => {
      const user = await makeUser(db);
      const before = new Date("2026-12-03T18:29:59.500Z");
      for (const remaining of [2, 1, 0])
        expect(await consumeOwnExportQuota(user.id, db, before)).toMatchObject({
          allowed: true,
          remaining,
        });
      expect(await consumeOwnExportQuota(user.id, db, before)).toMatchObject({
        allowed: false,
        retryAfterSec: 1,
      });
      expect(
        await consumeOwnExportQuota(user.id, db, new Date("2026-12-03T18:30:00.000Z")),
      ).toMatchObject({ allowed: true, remaining: 2 });
    }));

  it("new academic export uses the full authorized grid, not a visible page", () =>
    withAuthzRollback(async (db) => {
      const world = await seedAuthzFixtures(db);
      const viewer = world.fixtures.sa.viewer;
      const runtime = deps(db, viewer);
      const [session] = await db
        .insert(schema.academicSession)
        .values({
          label: "DEMO export 2026-27",
          startsOn: "2026-07-01",
          endsOn: "2027-06-30",
          isCurrent: true,
        })
        .returning();
      expect(session).toBeDefined();
      const student = world.fixtures.stuG1;
      await db.insert(schema.semesterResult).values({
        studentId: student.studentId!,
        sessionId: session!.id,
        semesterNo: 1,
        sgpa: "8.75",
        updatedBy: world.fixtures.sa.userId!,
      });
      const query = new URLSearchParams({
        campusId: student.campusId!,
        batchId: student.batchId!,
        sessionId: session!.id,
        semesterNo: "1",
        page: "2",
        pageSize: "25",
      });
      const response = await handleGetExportCsv(
        request(`/api/v1/exports/academics.semester.csv?${query}`),
        runtime,
      );
      expect(response.status).toBe(200);
      const text = await response.text();
      expect(text).toContain("8.75");
      const matching = new Set(
        Object.values(world.fixtures)
          .filter((actor) => actor.batchId === student.batchId && actor.studentId)
          .map((actor) => actor.studentId),
      );
      expect(text.trim().split("\n")).toHaveLength(matching.size + 1);
      expect(text).not.toContain(world.fixtures.stuJ1.studentId!);
      const list = getExportList("academics.semester")!;
      expect(list.formats).toEqual(["csv", "pdf"]);
      expect(
        (
          await handleGetExportCsv(
            request(`/api/v1/exports/academics.semester.csv?${query}`),
            deps(db, world.fixtures.caJ.viewer),
          )
        ).status,
      ).toBe(403);
    }));
});
