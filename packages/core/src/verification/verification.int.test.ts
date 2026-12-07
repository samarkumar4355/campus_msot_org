import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import { withRollback } from "@campus-msot/db/test-harness";

import { scopeFor, type Viewer } from "../authz";
import { seedAuthzFixtures } from "../authz/testing";
import { getOwnNotifications, markNotificationReadAction } from "../notifications";
import {
  submitNewWork,
  reviewWorkAction,
  requestWorkCorrectionAction,
  editWorkAction,
  getWorkItem,
} from "../work";
import {
  getVerificationDetail,
  listVerification,
  verificationOptions,
  getQueueItemKinds,
  VERIFICATION_LIST,
} from "./index";

const content = {
  kind: "oss_evidence",
  title: "DEMO contribution",
  details: { forge: "gitlab", prUrl: "https://gitlab.com/demo/project/-/merge_requests/1" },
} as const;
const deps = (db: Executor, viewer: Viewer) => ({ db, getViewer: () => Promise.resolve(viewer) });
describe("verification queue, notification privacy and transactional decisions", () => {
  it("scopes every filter and item, sorts oldest first, and permits only reviewer audiences", () =>
    withRollback(async (db) => {
      const { fixtures, campuses } = await seedAuthzFixtures(db);
      const own = deps(db, fixtures.stuG1.viewer);
      const first = await submitNewWork(content, own);
      const second = await submitNewWork({ ...content, title: "DEMO next" }, own);
      await db
        .update(schema.workItem)
        .set({ submittedAt: new Date(Date.now() - 10 * 86400000) })
        .where(eq(schema.workItem.id, first.id));
      const foreign = await submitNewWork(content, deps(db, fixtures.stuJ1.viewer));
      const scope = await scopeFor(fixtures.caG.viewer, "work_items", "read", { db });
      expect((await listVerification(scope, {}, db)).map((row) => row.id)).toEqual([
        first.id,
        second.id,
      ]);
      expect((await listVerification(scope, { olderThan: 5 }, db)).map((row) => row.id)).toEqual([
        first.id,
      ]);
      expect(await listVerification(scope, { kind: "certificate" }, db)).toEqual([]);
      expect(
        await listVerification(
          scope,
          { batch: fixtures.stuG1.batchId!, student: fixtures.stuG1.studentId! },
          db,
        ),
      ).toHaveLength(2);
      expect(await listVerification(scope, { status: "verified" }, db)).toEqual([]);
      for (const filters of [
        { campusId: campuses.J.id },
        { student: fixtures.stuJ1.studentId! },
        { batch: fixtures.stuJ1.batchId! },
      ])
        await expect(listVerification(scope, filters, db)).rejects.toMatchObject({
          name: "NotFoundError",
        });
      await expect(verificationOptions(scope, campuses.J.id, db)).rejects.toMatchObject({
        name: "NotFoundError",
      });
      await expect(
        getVerificationDetail(scope, "oss_evidence", foreign.id, db),
      ).rejects.toMatchObject({ name: "NotFoundError" });
      const member = await scopeFor(fixtures.stuG1.viewer, "work_items", "read", { db });
      await expect(listVerification(member, {}, db)).rejects.toMatchObject({
        name: "ForbiddenError",
      });
      const hq = await scopeFor(fixtures.sa.viewer, "work_items", "read", { db });
      expect(await listVerification(hq, {}, db)).toHaveLength(3);
      expect(await listVerification(hq, { campusId: campuses.J.id }, db)).toHaveLength(1);
      expect(getQueueItemKinds().map((kind) => kind.key)).toContain("platform_stats");
      expect(getQueueItemKinds()).toHaveLength(7);
      expect(VERIFICATION_LIST.defaults().sort).toEqual({ key: "submittedAt", dir: "asc" });
    }));
  it("commits decisions, private-safe notifications and ID-only jobs atomically, with own-only reads", () =>
    withRollback(async (db) => {
      const { fixtures } = await seedAuthzFixtures(db);
      const own = deps(db, fixtures.stuG1.viewer),
        admin = deps(db, fixtures.caG.viewer);
      const item = await submitNewWork(content, own);
      const input = {
        id: item.id,
        version: item.version,
        decision: "rejected",
        studentReason: "Please supply evidence",
        privateNote: "DEMO PRIVATE",
      };
      await expect(
        reviewWorkAction(input, {
          ...admin,
          writeAudit: () => Promise.reject(new Error("audit failed")),
        }),
      ).rejects.toThrow("audit failed");
      expect(await db.select().from(schema.notification)).toHaveLength(0);
      expect(await db.select().from(schema.workReview)).toHaveLength(0);
      await reviewWorkAction(input, admin);
      const scope = await scopeFor(fixtures.stuG1.viewer, "profile", "read", { db });
      const notices = await getOwnNotifications(scope, 1, db);
      expect(notices.unread).toBe(1);
      expect(notices.items[0]?.payload.message).toContain("Please supply evidence");
      expect(JSON.stringify(notices)).not.toContain("DEMO PRIVATE");
      const jobs = await db.execute(
        sql`select data from pgboss.job where name = 'email.notification' and data->>'notificationId' = ${notices.items[0]!.id}`,
      );
      expect(jobs.rows).toEqual([{ data: { notificationId: notices.items[0]!.id } }]);
      const peer = await scopeFor(fixtures.stuG2.viewer, "profile", "read", { db });
      expect((await getOwnNotifications(peer, 1, db)).items).toEqual([]);
      await expect(
        markNotificationReadAction({ id: notices.items[0]!.id }, deps(db, fixtures.stuG2.viewer)),
      ).rejects.toMatchObject({ name: "NotFoundError" });
      await markNotificationReadAction({ id: notices.items[0]!.id }, own);
      expect((await getOwnNotifications(scope, 1, db)).unread).toBe(0);
      const view = await getWorkItem(scope, item.id, db);
      expect(view.reviews[0]).not.toHaveProperty("privateNote");
      const reviewScope = await scopeFor(fixtures.caG.viewer, "work_items", "read", { db });
      expect(
        (await getVerificationDetail(reviewScope, "oss_evidence", item.id, db)).reviews[0]
          ?.privateNote,
      ).toBe("DEMO PRIVATE");
    }));
  it("notifies both correction outcomes and preserves review history across versions", () =>
    withRollback(async (db) => {
      const { fixtures } = await seedAuthzFixtures(db);
      const own = deps(db, fixtures.stuG1.viewer),
        admin = deps(db, fixtures.caG.viewer);
      const item = await submitNewWork(content, own);
      const verified = await reviewWorkAction(
        { id: item.id, version: item.version, decision: "verified" },
        admin,
      );
      const correction = await requestWorkCorrectionAction(
        { id: verified.id, version: verified.version },
        own,
      );
      const rejected = await reviewWorkAction(
        {
          id: correction.id,
          version: correction.version,
          decision: "rejected",
          studentReason: "DEMO keep original",
        },
        admin,
      );
      const next = await editWorkAction(
        { id: rejected.id, version: rejected.version, content },
        own,
      );
      await reviewWorkAction({ id: next.id, version: next.version, decision: "verified" }, admin);
      const notices = await db.select().from(schema.notification);
      expect(notices).toHaveLength(3);
      expect(notices.filter((row) => row.kind === "work.correction")).toHaveLength(2);
      const scope = await scopeFor(fixtures.caG.viewer, "work_items", "read", { db });
      expect(
        (await getVerificationDetail(scope, "oss_evidence", next.id, db)).reviews,
      ).toHaveLength(3);
    }));
});
