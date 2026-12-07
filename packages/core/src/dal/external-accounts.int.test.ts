// Prompt 10.2 integration tests: external_account uniqueness, handle change history, GitHub
// unverified, conflict flags, LinkedIn on the profile row, admin correction scope (P10-AC-2).
import { and, eq, inArray, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { createDb, createPool, schema, type Executor } from "@campus-msot/db";
import { makeBatch, makeCampus, makeStudent, makeUser } from "@campus-msot/db/test-fixtures";
import {
  testDatabaseUrls,
  testDb,
  testOwnerPool,
  withRollback,
} from "@campus-msot/db/test-harness";

import { NotFoundError, scopeFor, type AuthenticatedViewer } from "../authz";
import { normalizePlatformHandle } from "../profiles";
import { hashRateLimitKey } from "../ratelimit";
import {
  correctStudentHandle,
  HANDLE_CONFLICT_MESSAGE,
  listHandleConflicts,
  listStudentHandles,
  resolveHandleConflict,
  setOwnHandle,
  setOwnHandles,
  unlinkOwnHandle,
} from "./external-accounts";
import { RuleViolationError } from "./rules";

function studentViewer(
  userId: string,
  stu: { id: string; campusId: string; rollNo: string },
): AuthenticatedViewer {
  return {
    authenticated: true,
    userId,
    email: `${stu.rollNo.toLowerCase()}@students.mirai.test`,
    name: stu.rollNo,
    emailVerified: true,
    twoFactorEnabled: false,
    session: { id: "s", createdAt: new Date(), lastActiveAt: new Date(), reauthAt: new Date() },
    grants: [],
    student: {
      id: stu.id,
      campusId: stu.campusId,
      rollNo: stu.rollNo,
      status: "active",
      batchId: null,
      sectionId: null,
      // An incomplete student must still be able to link handles (onboarding).
      profileComplete: false,
    },
  };
}

function adminViewer(userId: string, campusId: string): AuthenticatedViewer {
  return {
    authenticated: true,
    userId,
    email: "ca@staff.mirai.test",
    name: "CA",
    emailVerified: true,
    twoFactorEnabled: false,
    session: { id: "s", createdAt: new Date(), lastActiveAt: new Date(), reauthAt: new Date() },
    grants: [{ id: "g", role: "campus_admin", campusId, title: "campus_manager" }],
  };
}

async function seed(db: Executor) {
  const cG = await makeCampus(db, { slug: "ext-g", name: "Ext G" });
  const cJ = await makeCampus(db, { slug: "ext-j", name: "Ext J" });
  await makeBatch(db, cG.id, { startYear: 2026, endYear: 2030, label: "2026–2030" });
  const mk = async (campusId: string, rollNo: string) => {
    const u = await makeUser(db, {
      name: rollNo,
      email: `${rollNo.toLowerCase()}@students.mirai.test`,
      status: "active",
    });
    const s = await makeStudent(db, campusId, {
      userId: u.id,
      rollNo,
      fullName: `DEMO ${rollNo}`,
      officialEmail: `${rollNo.toLowerCase()}@students.mirai.test`,
      status: "active",
      activatedAt: new Date(),
    });
    await db.insert(schema.studentProfile).values({ studentId: s.id });
    return { user: u, student: s };
  };
  const a = await mk(cG.id, "EXT-A");
  const b = await mk(cG.id, "EXT-B");
  const j = await mk(cJ.id, "EXT-J");
  const caG = await makeUser(db, {
    name: "CA G",
    email: "ca-g@staff.mirai.test",
    status: "active",
  });
  const caJ = await makeUser(db, {
    name: "CA J",
    email: "ca-j@staff.mirai.test",
    status: "active",
  });
  return { cG, cJ, a, b, j, caG, caJ };
}

async function ownScope(
  db: Executor,
  who: { user: { id: string }; student: { id: string; campusId: string; rollNo: string } },
) {
  return scopeFor(studentViewer(who.user.id, who.student), "profile", "write", { db });
}

async function accounts(db: Executor, studentId: string, platform: "github" | "leetcode") {
  return db
    .select()
    .from(schema.externalAccount)
    .where(
      and(
        eq(schema.externalAccount.studentId, studentId),
        eq(schema.externalAccount.platform, platform),
      ),
    );
}

function normalizeGitHub(tag: string) {
  const result = normalizePlatformHandle("github", `demo-new-${tag}`);
  if (!result.ok) throw new Error("Invalid GitHub race fixture");
  return result.value;
}

describe("external account service (Prompt 10.2, P10-AC-2)", () => {
  it("concurrent claims preserve the losing student's old handles and flag the conflict without partial batch writes", async () => {
    const db = testDb();
    const world = await db.transaction((tx) => seed(tx));
    const pool = createPool(testDatabaseUrls().runtime, {
      max: 2,
      applicationName: "phase10-handle-race",
    });
    const racingDb = createDb(pool);
    const blocker = await testOwnerPool().connect();
    const scopeA = await ownScope(db, world.a);
    const scopeB = await ownScope(db, world.b);
    const claim = normalizePlatformHandle("codeforces", "demo_raced_cf");
    if (!claim.ok) throw new Error("Invalid race fixture");
    const baseline = async (scope: Awaited<ReturnType<typeof ownScope>>, tag: string) =>
      db.transaction(async (tx) => {
        await setOwnHandle(scope, tx, { platform: "codeforces", input: `demo_old_${tag}` });
        await setOwnHandle(scope, tx, { platform: "github", input: `demo-old-${tag}` });
      });
    let pending: Promise<unknown>[] = [];
    try {
      await baseline(scopeA, "a");
      await baseline(scopeB, "b");
      await blocker.query("BEGIN");
      await blocker.query("LOCK TABLE external_account IN SHARE MODE");
      const run = (scope: Awaited<ReturnType<typeof ownScope>>, tag: string) =>
        racingDb.transaction((tx) =>
          setOwnHandles(scope, tx, { github: normalizeGitHub(tag), codeforces: claim.value }),
        );
      const a = run(scopeA, "a");
      const b = run(scopeB, "b");
      pending = [a, b];
      await expect
        .poll(
          async () => {
            const result = await db.execute<{ count: number }>(
              sql`SELECT count(*)::int AS count FROM pg_stat_activity WHERE application_name = 'phase10-handle-race' AND wait_event_type = 'Lock'`,
            );
            return result.rows[0]?.count;
          },
          { timeout: 5000, interval: 20 },
        )
        .toBe(2);
      await blocker.query("COMMIT");
      const results = await Promise.all([a, b]);
      expect(results.filter((result) => result.conflicts.length === 0)).toHaveLength(1);
      const loser = results.find((result) => result.conflicts.length > 0);
      expect(loser?.conflicts).toEqual(["codeforces"]);
      const loserTag = loser?.studentId === world.a.student.id ? "a" : "b";
      const old = await db
        .select()
        .from(schema.externalAccount)
        .where(
          and(
            eq(schema.externalAccount.studentId, loser!.studentId),
            eq(schema.externalAccount.active, true),
          ),
        );
      expect(old.map((row) => row.handle).sort()).toEqual(
        [`demo-old-${loserTag}`, `demo_old_${loserTag}`].sort(),
      );
      const [profile] = await db
        .select()
        .from(schema.studentProfile)
        .where(eq(schema.studentProfile.studentId, loser!.studentId));
      expect(profile?.githubUrl).toBe(`https://github.com/demo-old-${loserTag}`);
      expect(
        await db
          .select()
          .from(schema.handleConflict)
          .where(eq(schema.handleConflict.claimantStudentId, loser!.studentId)),
      ).toHaveLength(1);
    } finally {
      await blocker.query("ROLLBACK");
      await Promise.allSettled(pending);
      blocker.release();
      await pool.end();
      const studentIds = [world.a.student.id, world.b.student.id, world.j.student.id];
      const accountIds = db
        .select({ id: schema.externalAccount.id })
        .from(schema.externalAccount)
        .where(inArray(schema.externalAccount.studentId, studentIds));
      await db
        .delete(schema.platformSyncState)
        .where(inArray(schema.platformSyncState.externalAccountId, accountIds));
      await db
        .delete(schema.codeforcesCursor)
        .where(inArray(schema.codeforcesCursor.externalAccountId, accountIds));
      await db
        .delete(schema.codingMetricsCurrent)
        .where(inArray(schema.codingMetricsCurrent.studentId, studentIds));
      await db
        .delete(schema.codingMetricsHistory)
        .where(inArray(schema.codingMetricsHistory.studentId, studentIds));
      await db
        .delete(schema.handleConflict)
        .where(inArray(schema.handleConflict.claimantStudentId, studentIds));
      await db
        .delete(schema.externalAccount)
        .where(inArray(schema.externalAccount.studentId, studentIds));
      await db
        .delete(schema.studentProfile)
        .where(inArray(schema.studentProfile.studentId, studentIds));
      await db.delete(schema.rateLimitBucket).where(
        inArray(
          schema.rateLimitBucket.key,
          studentIds.map((id) => hashRateLimitKey("profile-save", id)),
        ),
      );
      await db.delete(schema.student).where(inArray(schema.student.id, studentIds));
      await db.delete(schema.batch).where(eq(schema.batch.campusId, world.cG.id));
      await db.delete(schema.campus).where(inArray(schema.campus.id, [world.cG.id, world.cJ.id]));
      await db
        .delete(schema.user)
        .where(
          inArray(schema.user.id, [
            world.a.user.id,
            world.b.user.id,
            world.j.user.id,
            world.caG.id,
            world.caJ.id,
          ]),
        );
    }
  });
  it("links a handle from a URL, keeps GitHub unverified and mirrors github_url; changing deactivates the old row", () =>
    withRollback(async (tx) => {
      const w = await seed(tx);
      const scope = await ownScope(tx, w.a);

      const linked = await setOwnHandle(scope, tx, {
        platform: "github",
        input: "https://github.com/Demo-A?tab=repositories",
      });
      expect(linked).toMatchObject({
        status: "linked",
        after: { handle: "Demo-A", url: "https://github.com/Demo-A" },
      });
      let rows = await accounts(tx, w.a.student.id, "github");
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        handleNormalized: "demo-a",
        active: true,
        ownershipVerifiedAt: null,
        platformUserId: null,
      });
      const [profile] = await tx
        .select()
        .from(schema.studentProfile)
        .where(eq(schema.studentProfile.studentId, w.a.student.id));
      expect(profile?.githubUrl).toBe("https://github.com/Demo-A");

      // Case-only change keeps the same row.
      const recased = await setOwnHandle(scope, tx, { platform: "github", input: "demo-a" });
      expect(recased.status).toBe("changed");
      rows = await accounts(tx, w.a.student.id, "github");
      expect(rows).toHaveLength(1);
      expect(rows[0]?.handle).toBe("demo-a");

      // Same input again: unchanged.
      expect((await setOwnHandle(scope, tx, { platform: "github", input: "@demo-a" })).status).toBe(
        "unchanged",
      );

      // A different handle: old row inactive (history kept), new active row.
      const changed = await setOwnHandle(scope, tx, { platform: "github", input: "demo-a2" });
      expect(changed).toMatchObject({ status: "changed", before: { handle: "demo-a" } });
      rows = await accounts(tx, w.a.student.id, "github");
      expect(rows.map((r) => [r.handleNormalized, r.active]).sort()).toEqual([
        ["demo-a", false],
        ["demo-a2", true],
      ]);

      // The released handle can now be claimed by someone else.
      const scopeB = await ownScope(tx, w.b);
      expect((await setOwnHandle(scopeB, tx, { platform: "github", input: "Demo-A" })).status).toBe(
        "linked",
      );
    }));

  it("refuses a handle another active student holds, raises one admin-visible flag, and admins can resolve it", () =>
    withRollback(async (tx) => {
      const w = await seed(tx);
      await setOwnHandle(await ownScope(tx, w.a), tx, { platform: "leetcode", input: "shared_1" });

      const scopeJ = await ownScope(tx, w.j);
      const first = await setOwnHandle(scopeJ, tx, {
        platform: "leetcode",
        input: "https://leetcode.com/u/SHARED_1/",
      });
      expect(first.status).toBe("conflict");
      if (first.status !== "conflict") return;
      expect(first.conflictId).toBeTruthy();
      expect(HANDLE_CONFLICT_MESSAGE).toBe(
        "This handle is already linked. Contact your campus admin.",
      );
      // Nothing was linked for J; A still holds it.
      expect(await accounts(tx, w.j.student.id, "leetcode")).toHaveLength(0);

      // A repeat attempt does not create a second open flag.
      const again = await setOwnHandle(scopeJ, tx, { platform: "leetcode", input: "shared_1" });
      expect(again.status === "conflict" && again.conflictId).toBe(first.conflictId);
      const flags = await tx.select().from(schema.handleConflict);
      expect(flags).toHaveLength(1);
      expect(flags[0]).toMatchObject({
        claimantStudentId: w.j.student.id,
        holderStudentId: w.a.student.id,
        platform: "leetcode",
        handleNormalized: "shared_1",
      });

      // Campus G admin sees the flag on the holder (claimant on another campus is not identified).
      const scopeCaG = await scopeFor(adminViewer(w.caG.id, w.cG.id), "students", "write", {
        db: tx,
      });
      const onHolder = await listHandleConflicts(scopeCaG, w.a.student.id, tx);
      expect(onHolder).toEqual([
        expect.objectContaining({
          role: "holder",
          attemptedHandle: "SHARED_1",
          otherStudent: null,
        }),
      ]);
      // Campus J admin sees it on the claimant and may resolve it.
      const scopeCaJ = await scopeFor(adminViewer(w.caJ.id, w.cJ.id), "students", "write", {
        db: tx,
      });
      const onClaimant = await listHandleConflicts(scopeCaJ, w.j.student.id, tx);
      expect(onClaimant[0]?.role).toBe("claimant");
      await resolveHandleConflict(scopeCaJ, tx, {
        conflictId: first.conflictId!,
        actorUserId: w.caJ.id,
        note: "Asked the student to use their own account.",
      });
      expect(await listHandleConflicts(scopeCaJ, w.j.student.id, tx)).toEqual([]);
    }));

  it("stores LinkedIn on the profile row and blocks removing required platforms; optional ones unlink", () =>
    withRollback(async (tx) => {
      const w = await seed(tx);
      const scope = await ownScope(tx, w.a);
      const li = await setOwnHandle(scope, tx, {
        platform: "linkedin",
        input: "https://in.linkedin.com/in/demo-a?utm_source=share",
      });
      expect(li).toMatchObject({
        status: "linked",
        after: { handle: "demo-a", url: "https://www.linkedin.com/in/demo-a" },
      });
      await setOwnHandle(scope, tx, { platform: "codeforces", input: "demo_cf" });

      const handles = await listStudentHandles(scope, w.a.student.id, tx);
      expect(handles.map((h) => [h.platform, h.handle])).toEqual([
        ["linkedin", "demo-a"],
        ["codeforces", "demo_cf"],
      ]);

      await expect(unlinkOwnHandle(scope, tx, { platform: "linkedin" })).rejects.toMatchObject({
        code: "handle_required",
      });
      const unlinked = await unlinkOwnHandle(scope, tx, { platform: "codeforces" });
      expect(unlinked.status).toBe("unlinked");
      expect((await listStudentHandles(scope, w.a.student.id, tx)).map((h) => h.platform)).toEqual([
        "linkedin",
      ]);

      // Wrong-platform input is rejected before anything is written.
      await expect(
        setOwnHandle(scope, tx, { platform: "leetcode", input: "https://github.com/demo" }),
      ).rejects.toBeInstanceOf(RuleViolationError);
      // A student can only read their own handles.
      await expect(listStudentHandles(scope, w.b.student.id, tx)).rejects.toBeInstanceOf(
        NotFoundError,
      );
    }));

  it("admin correction: own campus only (other campus → 404), conflicts refused with the holder named", () =>
    withRollback(async (tx) => {
      const w = await seed(tx);
      await setOwnHandle(await ownScope(tx, w.b), tx, { platform: "gfg", input: "taken_gfg" });
      await setOwnHandle(await ownScope(tx, w.j), tx, { platform: "gfg", input: "j_gfg" });
      const scopeCaG = await scopeFor(adminViewer(w.caG.id, w.cG.id), "students", "write", {
        db: tx,
      });

      const set = await correctStudentHandle(scopeCaG, tx, {
        studentId: w.a.student.id,
        platform: "hackerrank",
        value: "hackerrank.com/profile/demo_hr",
      });
      expect(set).toMatchObject({ status: "linked", campusId: w.cG.id });
      const cleared = await correctStudentHandle(scopeCaG, tx, {
        studentId: w.a.student.id,
        platform: "hackerrank",
        value: null,
      });
      expect(cleared.status).toBe("unlinked");

      await expect(
        correctStudentHandle(scopeCaG, tx, {
          studentId: w.a.student.id,
          platform: "gfg",
          value: "TAKEN_GFG",
        }),
      ).rejects.toThrow(/already linked to student EXT-B/);
      await expect(
        correctStudentHandle(scopeCaG, tx, {
          studentId: w.a.student.id,
          platform: "gfg",
          value: "j_gfg",
        }),
      ).rejects.toThrow(/student on another campus/);
      await expect(
        correctStudentHandle(scopeCaG, tx, {
          studentId: w.j.student.id,
          platform: "gfg",
          value: "new_gfg",
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
      // Admin corrections never raise conflict flags (the admin is the resolver).
      expect(await tx.select().from(schema.handleConflict)).toHaveLength(0);
    }));
});
