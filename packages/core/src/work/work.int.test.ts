import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import { expectPgError, withRollback } from "@campus-msot/db/test-harness";

import { writeAudit } from "../audit";
import { ANONYMOUS_VIEWER, scopeFor, type ActionRuntimeDeps, type Viewer } from "../authz";
import { seedAuthzFixtures } from "../authz/testing";
import { DEFAULT_SCORING_CONFIG_V1, recomputeStudent } from "../scoring";
import { clearStudentRecomputes, queuedStudentRecomputes } from "../scoring/test-queue";
import {
  createWorkDraftAction,
  deleteWorkAction,
  editWorkAction,
  submitWorkAction,
  withdrawWorkAction,
  getWorkItem,
  submitNewWork,
  type WorkContent,
  type WorkMutationResult,
} from "./index";

const project: WorkContent = {
  kind: "project",
  title: "DEMO deployed project",
  details: {
    shortDesc: "A real deployment link",
    longDesc: "DEMO test project",
    category: "personal",
    role: "Author",
    techTags: ["TypeScript"],
    liveUrl: "https://example.test/app",
    hasRealUsers: false,
    team: [],
  },
};
const target = (item: WorkMutationResult) => ({ id: item.id, version: item.version });
function deps(db: Executor, viewer: Viewer): ActionRuntimeDeps {
  return { db, getViewer: () => Promise.resolve(viewer) };
}
async function setup(db: Executor) {
  const world = await seedAuthzFixtures(db);
  return { world, own: deps(db, world.fixtures.stuG1.viewer) };
}
async function submitted(db: Executor) {
  const ctx = await setup(db);
  const draft = await createWorkDraftAction(project, ctx.own);
  const item = await submitWorkAction(target(draft), ctx.own);
  return { ...ctx, item };
}
describe("work domain and database acceptance", () => {
  it("publishes on submit (no approval step) and the work counts toward readiness at once", () =>
    withRollback(async (db) => {
      const { own, world } = await setup(db);
      const studentId = world.fixtures.stuG1.studentId!;
      await db
        .insert(schema.scoringConfigVersion)
        .values({ version: 1, status: "active", config: DEFAULT_SCORING_CONFIG_V1 })
        .onConflictDoNothing({ target: schema.scoringConfigVersion.version });
      await recomputeStudent(studentId, "2026-12-01", db, false);
      const [baseline] = await db
        .select()
        .from(schema.readinessScoreCurrent)
        .where(eq(schema.readinessScoreCurrent.studentId, studentId));
      await clearStudentRecomputes(db, studentId);
      const item = await submitNewWork(project, own);
      expect(item.status).toBe("verified");
      expect(await queuedStudentRecomputes(db, studentId)).toBe(1);
      const [row] = await db.select().from(schema.workItem).where(eq(schema.workItem.id, item.id));
      expect(row?.submittedAt).toBeInstanceOf(Date);
      expect(row?.verifiedAt).toBeInstanceOf(Date);
      await recomputeStudent(studentId, "2026-12-01", db, false);
      const [after] = await db
        .select()
        .from(schema.readinessScoreCurrent)
        .where(eq(schema.readinessScoreCurrent.studentId, studentId));
      expect(Number(after!.projectsGithub)).toBeGreaterThan(Number(baseline!.projectsGithub));
    }));
  it("atomically submits new work and rolls back creation when submission audit fails", () =>
    withRollback(async (db) => {
      const { own } = await setup(db);
      await expect(
        submitNewWork(project, {
          ...own,
          writeAudit: (input, tx) => {
            if (input.action === "work.submit") throw new Error("DEMO submit audit failure");
            return writeAudit(input, tx);
          },
        }),
      ).rejects.toThrow("DEMO submit audit failure");
      expect(await db.select().from(schema.workItem)).toHaveLength(0);
      const item = await submitNewWork(project, own);
      expect(item.status).toBe("verified");
    }));
  it("rolls back a draft when the audit write fails", () =>
    withRollback(async (db) => {
      const { own } = await setup(db);
      const failAudit: NonNullable<ActionRuntimeDeps["writeAudit"]> = () =>
        Promise.reject(new Error("DEMO audit failure"));
      await expect(
        createWorkDraftAction(
          { ...project, title: "Must roll back" },
          { ...own, writeAudit: failAudit },
        ),
      ).rejects.toThrow("DEMO audit failure");
      expect(
        await db.select().from(schema.workItem).where(eq(schema.workItem.title, "Must roll back")),
      ).toHaveLength(0);
    }));
  it("refuses linking another student's project", () =>
    withRollback(async (db) => {
      const { world, item } = await submitted(db);
      await expect(
        createWorkDraftAction(
          {
            kind: "hackathon",
            title: "DEMO",
            details: {
              eventName: "Demo",
              organiser: "Demo",
              level: "college",
              result: "winner",
              eventDate: "2026-11-01",
              proofUrl: "https://example.test",
              projectWorkItemId: item.id,
            },
          },
          deps(db, world.fixtures.stuG2.viewer),
        ),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    }));
  it("creates every subtype and derives campus from the student; missing live URL fails and repo is optional", () =>
    withRollback(async (db) => {
      const { own, world } = await setup(db);
      const item = await createWorkDraftAction(project, own);
      expect(item.campusId).toBe(world.campuses.G.id);
      const [detail] = await db
        .select()
        .from(schema.project)
        .where(eq(schema.project.workItemId, item.id));
      expect(detail?.repoUrl).toBeNull();
      await expect(
        createWorkDraftAction({ ...project, campusId: world.campuses.J.id }, own),
      ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
      const other: readonly WorkContent[] = [
        {
          kind: "achievement",
          title: "DEMO award",
          details: {
            description: "Award",
            issuer: "DEMO",
            eventName: "DEMO",
            achievedOn: "2026-11-01",
            resultRank: "1",
            category: "Technical",
            proofUrl: "https://example.test/proof",
          },
        },
        {
          kind: "certificate",
          title: "DEMO certificate",
          details: {
            issuer: "DEMO",
            area: "CS",
            issuedOn: "2026-11-01",
            verificationUrl: "https://example.test/verify",
          },
        },
        {
          kind: "hackathon",
          title: "DEMO hackathon",
          details: {
            eventName: "DEMO",
            organiser: "DEMO",
            level: "college",
            result: "winner",
            eventDate: "2026-11-01",
            proofUrl: "https://example.test/proof",
            projectWorkItemId: item.id,
          },
        },
        {
          kind: "oss_evidence",
          title: "DEMO PR",
          details: { prUrl: "https://gitlab.com/demo/project/-/merge_requests/1", forge: "gitlab" },
        },
        {
          kind: "oss_program",
          title: "DEMO programme",
          details: {
            program: "gsoc",
            year: 2026,
            org: "DEMO",
            proofUrl: "https://example.test/proof",
          },
        },
      ];
      for (const content of other) {
        const saved = await createWorkDraftAction(content, own);
        const view = await getWorkItem(
          await scopeFor(world.fixtures.stuG1.viewer, "profile", "read", { db }),
          saved.id,
          db,
        );
        expect(view.item.title).toBe(content.title);
        expect(view.details).toMatchObject(content.details);
      }
      await expectPgError(
        db,
        (tx) => tx.execute(sql`UPDATE project SET live_url = NULL WHERE work_item_id = ${item.id}`),
        { code: "23502" },
      );
      await expectPgError(
        db,
        (tx) =>
          tx.execute(
            sql`UPDATE project SET live_url = 'http://example.test' WHERE work_item_id = ${item.id}`,
          ),
        { code: "23514" },
      );
      await expectPgError(
        db,
        (tx) =>
          tx.execute(
            sql`UPDATE project SET short_desc = repeat('a',161) WHERE work_item_id = ${item.id}`,
          ),
        { code: "23514" },
      );
      await expectPgError(
        db,
        (tx) =>
          tx.execute(
            sql`UPDATE project SET long_desc = repeat('a',4001) WHERE work_item_id = ${item.id}`,
          ),
        { code: "23514" },
      );
      await expectPgError(
        db,
        (tx) =>
          tx.execute(
            sql`UPDATE project SET tech_tags = array_fill('tag'::text,ARRAY[16]) WHERE work_item_id = ${item.id}`,
          ),
        { code: "23514" },
      );
      await expectPgError(
        db,
        (tx) => tx.execute(sql`UPDATE certificate SET verification_url = NULL`),
        { code: "23502" },
      );
      await expectPgError(
        db,
        (tx) =>
          tx.insert(schema.certificate).values({
            workItemId: item.id,
            issuer: "DEMO",
            area: "CS",
            issuedOn: "2026-11-01",
            verificationUrl: "https://example.test",
          }),
        { code: "23514" },
      );
    }));
  it("edits a published item, unpublishes, republishes and soft-deletes, with audited version checks", () =>
    withRollback(async (db) => {
      const { own, item } = await submitted(db);
      const edited = await editWorkAction(
        { ...target(item), content: { ...project, title: "Edited" } },
        own,
      );
      expect(edited.status).toBe("verified");
      await expect(editWorkAction({ ...target(item), content: project }, own)).rejects.toThrow();
      const withdrawn = await withdrawWorkAction(target(edited), own);
      expect(withdrawn.status).toBe("draft");
      const republished = await submitWorkAction(target(withdrawn), own);
      expect(republished.status).toBe("verified");
      const deleted = await deleteWorkAction(target(republished), own);
      expect(deleted.deletedAt).toBeInstanceOf(Date);
      await expect(submitWorkAction(target(deleted), own)).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      const logs = await db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.entityId, item.id));
      expect(logs.map((row) => row.action)).toEqual(
        expect.arrayContaining([
          "work.create",
          "work.submit",
          "work.edit",
          "work.withdraw",
          "work.delete",
        ]),
      );
    }));
  it("denies anonymous, peer and cross-campus access; peers on campus see published work", () =>
    withRollback(async (db) => {
      const { world, item } = await submitted(db);
      await expect(
        createWorkDraftAction(project, deps(db, ANONYMOUS_VIEWER)),
      ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
      await expect(
        editWorkAction(
          { ...target(item), content: project },
          deps(db, world.fixtures.stuG2.viewer),
        ),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expectPgError(
        db,
        (tx) =>
          tx.insert(schema.workReview).values({
            workItemId: item.id,
            itemVersion: 99,
            reviewerUserId: world.fixtures.caG.userId!,
            decision: "verified",
          }),
        { code: "23514", constraint: "work_review_current_version" },
      );
      const memberScope = await scopeFor(world.fixtures.stuG2.viewer, "work_items", "read", { db });
      const member = await getWorkItem(memberScope, item.id, db);
      expect(member.item.title).toBe(project.title);
      expect(member.reviews).toEqual([]);
      const staff = await getWorkItem(
        await scopeFor(world.fixtures.caG.viewer, "work_items", "read", { db }),
        item.id,
        db,
      );
      expect(staff.item.status).toBe("verified");
      await expect(
        getWorkItem(
          await scopeFor(world.fixtures.caJ.viewer, "work_items", "read", { db }),
          item.id,
          db,
        ),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    }));
  it("enforces all count limits and frees the cap when an item is deleted", () =>
    withRollback(async (db) => {
      const { own } = await setup(db);
      const kinds: readonly [WorkContent, number][] = [
        [project, 20],
        [
          {
            kind: "achievement",
            title: "DEMO",
            details: {
              description: "Demo",
              issuer: "Demo",
              eventName: "Demo",
              achievedOn: "2026-11-01",
              resultRank: "1",
              category: "Demo",
              proofUrl: "https://example.test",
            },
          },
          50,
        ],
        [
          {
            kind: "certificate",
            title: "DEMO",
            details: {
              issuer: "Demo",
              area: "CS",
              issuedOn: "2026-11-01",
              verificationUrl: "https://example.test",
            },
          },
          50,
        ],
      ];
      for (const [content, limit] of kinds) {
        const items: WorkMutationResult[] = [];
        for (let i = 0; i < limit; i++) items.push(await createWorkDraftAction(content, own));
        await expect(createWorkDraftAction(content, own)).rejects.toMatchObject({
          code: "VALIDATION_ERROR",
        });
        await submitWorkAction(target(items[0]!), own);
        await expect(createWorkDraftAction(content, own)).rejects.toMatchObject({
          code: "VALIDATION_ERROR",
        });
        await deleteWorkAction(target(items[1]!), own);
        await expect(createWorkDraftAction(content, own)).resolves.toBeDefined();
      }
    }));
  it("follows a campus transfer and denies stale-campus access; has both required queue indexes", () =>
    withRollback(async (db) => {
      const { own, world } = await setup(db);
      const item = await createWorkDraftAction(project, own);
      await db
        .update(schema.enrolment)
        .set({ isActive: false, endsOn: "2026-11-28" })
        .where(eq(schema.enrolment.studentId, item.studentId));
      await db
        .update(schema.student)
        .set({ campusId: world.campuses.J.id })
        .where(eq(schema.student.id, item.studentId));
      const [updated] = await db
        .select()
        .from(schema.workItem)
        .where(eq(schema.workItem.id, item.id));
      expect(updated?.campusId).toBe(world.campuses.J.id);
      await expect(submitWorkAction(target(item), own)).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      const indexes = await db.execute<{ indexdef: string }>(
        sql`SELECT indexdef FROM pg_indexes WHERE tablename = 'work_item'`,
      );
      expect(indexes.rows.map((row) => row.indexdef).join("\n")).toContain(
        "(campus_id, status, submitted_at)",
      );
      expect(indexes.rows.map((row) => row.indexdef).join("\n")).toContain(
        "(student_id, kind, status)",
      );
    }));
});
