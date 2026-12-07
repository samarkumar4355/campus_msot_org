import { eq, inArray, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import { expectPgError, withRollback } from "@campus-msot/db/test-harness";

import { writeAudit } from "../audit";
import { ANONYMOUS_VIEWER, scopeFor, type ActionRuntimeDeps, type Viewer } from "../authz";
import { seedAuthzFixtures } from "../authz/testing";
import { DEFAULT_SCORING_CONFIG_V1, previewWorkImpact, recomputeStudent } from "../scoring";
import { clearStudentRecomputes, queuedStudentRecomputes } from "../scoring/test-queue";
import {
  createWorkDraftAction,
  deleteWorkAction,
  editWorkAction,
  requestWorkCorrectionAction,
  reviewWorkAction,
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
const approved = {
  decision: "verified",
  mentorRating: 4,
  liveLinkOk: true,
  realUsersConfirmed: false,
} as const;
const target = (item: WorkMutationResult) => ({ id: item.id, version: item.version });
function deps(db: Executor, viewer: Viewer): ActionRuntimeDeps {
  return { db, getViewer: () => Promise.resolve(viewer) };
}
async function setup(db: Executor) {
  const world = await seedAuthzFixtures(db);
  return {
    world,
    own: deps(db, world.fixtures.stuG1.viewer),
    admin: deps(db, world.fixtures.caG.viewer),
  };
}
async function submitted(db: Executor) {
  const ctx = await setup(db);
  const draft = await createWorkDraftAction(project, ctx.own);
  const item = await submitWorkAction(target(draft), ctx.own);
  return { ...ctx, item };
}
describe("work domain and database acceptance", () => {
  it("AC-RDY-02 leaves pending work unscored and verification matches the impact preview", () =>
    withRollback(async (db) => {
      const { own, admin, world } = await setup(db);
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
      const item = await submitNewWork(project, own);
      const pending = await recomputeStudent(studentId, "2026-12-01", db, false);
      expect(pending.changed).toBe(false);
      const preview = await previewWorkImpact({ ...target(item), ...approved }, "2026-12-01", db);
      expect(preview.totalBefore).toBe(Number(baseline!.total));
      expect(preview.area).toBe("projectsGithub");
      const [stillPending] = await db
        .select({ status: schema.workItem.status })
        .from(schema.workItem)
        .where(eq(schema.workItem.id, item.id));
      expect(stillPending?.status).toBe("pending");
      const [beforeDecision] = await db
        .select({ total: schema.readinessScoreCurrent.total })
        .from(schema.readinessScoreCurrent)
        .where(eq(schema.readinessScoreCurrent.studentId, studentId));
      expect(beforeDecision?.total).toBe(baseline!.total);
      await reviewWorkAction({ ...target(item), ...approved }, admin);
      await recomputeStudent(studentId, "2026-12-01", db, false);
      const [actual] = await db
        .select()
        .from(schema.readinessScoreCurrent)
        .where(eq(schema.readinessScoreCurrent.studentId, studentId));
      expect(Number(actual!.projectsGithub)).toBe(preview.areaAfter);
      expect(Number(actual!.total)).toBe(preview.totalAfter);
      expect(actual!.category).toBe(preview.categoryAfter);
      const jobs = await db.execute<{ count: number }>(sql`
        SELECT count(*)::int AS count FROM pgboss.job
        WHERE name = 'readiness.recompute.student' AND data->>'studentId' = ${studentId}
      `);
      expect(jobs.rows[0]!.count).toBe(1);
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
      expect(item.status).toBe("pending");
    }));
  it("rolls back both a draft and an approval when the audit write fails", () =>
    withRollback(async (db) => {
      const { own, admin, item } = await submitted(db);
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
      await expect(
        reviewWorkAction({ ...target(item), ...approved }, { ...admin, writeAudit: failAudit }),
      ).rejects.toThrow("DEMO audit failure");
      const [unchanged] = await db
        .select()
        .from(schema.workItem)
        .where(eq(schema.workItem.id, item.id));
      expect(unchanged?.status).toBe("pending");
      expect(
        await db.select().from(schema.workReview).where(eq(schema.workReview.workItemId, item.id)),
      ).toHaveLength(0);
    }));
  it("refuses another student's linked project and does not publish unconfirmed project or certificate reviews", () =>
    withRollback(async (db) => {
      const { own, admin, world, item } = await submitted(db);
      await expect(
        reviewWorkAction(
          {
            ...target(item),
            decision: "verified",
            mentorRating: 4,
            liveLinkOk: false,
            realUsersConfirmed: false,
          },
          admin,
        ),
      ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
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
      const certificate = await createWorkDraftAction(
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
        own,
      );
      await submitWorkAction(target(certificate), own);
      await expect(
        reviewWorkAction(
          { ...target(certificate), decision: "verified", certificateChecked: false },
          admin,
        ),
      ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
      const approvedCertificate = await reviewWorkAction(
        { ...target(certificate), decision: "verified", certificateChecked: true },
        admin,
      );
      expect(approvedCertificate.status).toBe("verified");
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
  it("edits, withdraws, resubmits, rejects, edits back to pending and soft-deletes, with audited version checks", () =>
    withRollback(async (db) => {
      const { own, admin, item } = await submitted(db);
      const edited = await editWorkAction(
        { ...target(item), content: { ...project, title: "Edited" } },
        own,
      );
      await expect(reviewWorkAction({ ...target(item), ...approved }, admin)).rejects.toMatchObject(
        { code: "VALIDATION_ERROR" },
      );
      const withdrawn = await withdrawWorkAction(target(edited), own);
      expect(withdrawn.status).toBe("draft");
      const pending = await submitWorkAction(target(withdrawn), own);
      await expect(
        reviewWorkAction({ ...target(pending), decision: "rejected" }, admin),
      ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
      await reviewWorkAction(
        {
          ...target(pending),
          decision: "rejected",
          studentReason: "Fix deployment",
          privateNote: "Internal",
        },
        admin,
      );
      const resubmitted = await editWorkAction({ ...target(pending), content: project }, own);
      expect(resubmitted.status).toBe("pending");
      const deleted = await deleteWorkAction(target(resubmitted), own);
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
          "work.review",
          "work.delete",
        ]),
      );
      expect(JSON.stringify(logs)).not.toContain("Internal");
    }));
  it("keeps verified work on correction rejection; resubmission and approval atomically replace it", () =>
    withRollback(async (db) => {
      const { own, admin, item, world } = await submitted(db);
      const verified = await reviewWorkAction({ ...target(item), ...approved }, admin);
      await expect(
        editWorkAction({ ...target(verified), content: project }, own),
      ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
      await expect(deleteWorkAction(target(verified), own)).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
      });
      const correction = await requestWorkCorrectionAction(
        { ...target(verified), content: { ...project, title: "Corrected" } },
        own,
      );
      await expect(requestWorkCorrectionAction(target(verified), own)).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
      });
      expect(correction.status).toBe("correction_pending");
      const [linked] = await db
        .select()
        .from(schema.workItem)
        .where(eq(schema.workItem.id, correction.id));
      expect(linked?.supersedesId).toBe(item.id);
      await clearStudentRecomputes(db, world.fixtures.stuG1.studentId!);
      await reviewWorkAction(
        {
          ...target(correction),
          decision: "rejected",
          studentReason: "Explain the change",
          privateNote: "Hidden",
        },
        admin,
      );
      expect(await queuedStudentRecomputes(db, world.fixtures.stuG1.studentId!)).toBe(1);
      const self = await scopeFor(world.fixtures.stuG1.viewer, "profile", "read", { db });
      expect((await getWorkItem(self, item.id, db)).item.status).toBe("verified");
      const rejected = await getWorkItem(self, correction.id, db);
      expect(rejected.reviews[0]?.studentReason).toBe("Explain the change");
      expect(rejected.reviews[0]).not.toHaveProperty("privateNote");
      const revised = await editWorkAction(
        { ...target(correction), content: { ...project, title: "Final correction" } },
        own,
      );
      await db
        .insert(schema.scoringConfigVersion)
        .values({ version: 1, status: "active", config: DEFAULT_SCORING_CONFIG_V1 })
        .onConflictDoNothing({ target: schema.scoringConfigVersion.version });
      const studentId = world.fixtures.stuG1.studentId!;
      const impact = await previewWorkImpact({ ...target(revised), ...approved }, "2026-12-01", db);
      await clearStudentRecomputes(db, studentId);
      await reviewWorkAction({ ...target(revised), ...approved }, admin);
      expect(await queuedStudentRecomputes(db, studentId)).toBe(1);
      await recomputeStudent(studentId, "2026-12-01", db, false);
      const [score] = await db
        .select()
        .from(schema.readinessScoreCurrent)
        .where(eq(schema.readinessScoreCurrent.studentId, studentId));
      expect(Number(score!.total)).toBe(impact.totalAfter);
      await expect(getWorkItem(self, item.id, db)).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect((await getWorkItem(self, revised.id, db)).item.status).toBe("verified");
      const [original] = await db
        .select()
        .from(schema.workItem)
        .where(eq(schema.workItem.id, item.id));
      expect(original?.archivedAt).toBeInstanceOf(Date);
      expect(original?.deletedAt).toBeNull();
    }));
  it("approves a correction directly, and permits deleting a correction without altering verified work", () =>
    withRollback(async (db) => {
      const { own, admin, item } = await submitted(db);
      await reviewWorkAction({ ...target(item), ...approved }, admin);
      const removed = await requestWorkCorrectionAction(target(item), own);
      await deleteWorkAction(target(removed), own);
      const correction = await requestWorkCorrectionAction(target(item), own);
      await reviewWorkAction({ ...target(correction), ...approved }, admin);
      const rows = await db
        .select()
        .from(schema.workItem)
        .where(inArray(schema.workItem.id, [item.id, correction.id]));
      expect(rows.filter((row) => row.status === "verified" && !row.archivedAt)).toHaveLength(1);
    }));
  it("denies anonymous, peer, cross-campus and self-review attempts in both services and the database", () =>
    withRollback(async (db) => {
      const { own, admin, world, item } = await submitted(db);
      await expect(
        createWorkDraftAction(project, deps(db, ANONYMOUS_VIEWER)),
      ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
      await expect(
        editWorkAction(
          { ...target(item), content: project },
          deps(db, world.fixtures.stuG2.viewer),
        ),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        reviewWorkAction({ ...target(item), ...approved }, deps(db, world.fixtures.caJ.viewer)),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(reviewWorkAction({ ...target(item), ...approved }, own)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      const president = deps(db, world.fixtures.presG.viewer);
      const presItem = await submitWorkAction(
        target(await createWorkDraftAction(project, president)),
        president,
      );
      await expect(
        reviewWorkAction({ ...target(presItem), ...approved }, president),
      ).rejects.toMatchObject({ reason: "self_verification_forbidden" });
      await expectPgError(
        db,
        (tx) =>
          tx.insert(schema.workReview).values({
            workItemId: presItem.id,
            itemVersion: presItem.version,
            reviewerUserId: world.fixtures.presG.userId!,
            decision: "verified",
          }),
        { code: "23514", constraint: "work_review_not_owner" },
      );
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
      await expect(getWorkItem(memberScope, item.id, db)).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      await reviewWorkAction(
        { ...target(item), ...approved, privateNote: "Never for students" },
        admin,
      );
      const member = await getWorkItem(memberScope, item.id, db);
      expect(member.item.title).toBe(project.title);
      expect(member.reviews).toEqual([]);
      const owner = await getWorkItem(
        await scopeFor(world.fixtures.stuG1.viewer, "profile", "read", { db }),
        item.id,
        db,
      );
      expect(owner.reviews[0]?.mentorRating).toBe(4);
      expect(owner.reviews[0]).not.toHaveProperty("privateNote");
      const staff = await getWorkItem(
        await scopeFor(world.fixtures.caG.viewer, "work_items", "read", { db }),
        item.id,
        db,
      );
      expect(staff.reviews[0]?.privateNote).toBe("Never for students");
      await expect(
        getWorkItem(
          await scopeFor(world.fixtures.caJ.viewer, "work_items", "read", { db }),
          item.id,
          db,
        ),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    }));
  it("enforces all count limits while permitting a correction at the cap and freeing deleted drafts", () =>
    withRollback(async (db) => {
      const { own, admin } = await setup(db);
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
        const first = items[0]!;
        await submitWorkAction(target(first), own);
        await reviewWorkAction({ ...target(first), ...approved, certificateChecked: true }, admin);
        const correction = await requestWorkCorrectionAction(target(first), own);
        await expect(createWorkDraftAction(content, own)).rejects.toMatchObject({
          code: "VALIDATION_ERROR",
        });
        await reviewWorkAction(
          { ...target(correction), ...approved, certificateChecked: true },
          admin,
        );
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
