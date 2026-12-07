import { and, eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";

import {
  NotFoundError,
  ValidationError,
  scopeFor,
  type AuthenticatedViewer,
} from "@campus-msot/core/authz";
import { schema, seedAuthzFixtures, withAuthzRollback } from "@campus-msot/core/authz/testing";
import { setOwnHandle, unlinkOwnHandle } from "@campus-msot/core/dal";
import { getCodeforcesCard, recordAdapterResult } from "@campus-msot/core/sync";
import { metricsResult } from "@campus-msot/integrations/codeforces";

import { validateCodeforcesLink } from "../../../../packages/core/src/sync/codeforces-client";
import { probeDeps } from "./hq-probes";

import { resyncOwnCodeforcesAction, resyncStudentCodeforcesAction } from "@/lib/codeforces-actions";
import { finishOnboardingAction } from "@/lib/onboarding-actions";

async function world(tx: Parameters<Parameters<typeof withAuthzRollback>[0]>[0]) {
  const fixtures = await seedAuthzFixtures(tx);
  const viewer = fixtures.fixtures.stuG1.viewer as AuthenticatedViewer;
  const scope = await scopeFor(viewer, "profile", "write", { db: tx });
  const linked = await setOwnHandle(scope, tx, {
    platform: "codeforces",
    input: "demo_cf_original",
  });
  const [account] = await tx
    .select()
    .from(schema.externalAccount)
    .where(
      and(
        eq(schema.externalAccount.studentId, linked.studentId),
        eq(schema.externalAccount.platform, "codeforces"),
        eq(schema.externalAccount.active, true),
      ),
    );
  if (!account) throw new Error("Missing linked test account");
  return { fixtures, viewer, scope, account, studentId: linked.studentId };
}

describe("Codeforces actions and lifecycle (11.4)", () => {
  it("own resync uses the viewer's student, is audited, and caps at 3/hour; campus admin caps at 10 across targets", () =>
    withAuthzRollback(async (tx) => {
      const w = await world(tx);
      const ownDeps = probeDeps({ tx, fixtures: w.fixtures, viewer: w.viewer });
      await expect(
        resyncOwnCodeforcesAction({ studentId: w.fixtures.fixtures.stuJ1.studentId }, ownDeps),
      ).rejects.toBeInstanceOf(ValidationError);
      for (let i = 0; i < 3; i++) await resyncOwnCodeforcesAction({}, ownDeps);
      await expect(resyncOwnCodeforcesAction({}, ownDeps)).rejects.toMatchObject({
        code: "resync_rate_limited",
      });
      const adminDeps = probeDeps({
        tx,
        fixtures: w.fixtures,
        viewer: w.fixtures.fixtures.caG.viewer,
      });
      for (let i = 0; i < 10; i++)
        await resyncStudentCodeforcesAction({ studentId: w.studentId }, adminDeps);
      await expect(
        resyncStudentCodeforcesAction({ studentId: w.studentId }, adminDeps),
      ).rejects.toMatchObject({ code: "resync_rate_limited" });
      const audits = await tx
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, "codeforces.resync"));
      expect(audits).toHaveLength(13);
      expect(audits.every((row) => row.entityId === w.studentId)).toBe(true);
    }));
  it("another-campus admin gets 404 for resync and stats reads, with no resync audit", () =>
    withAuthzRollback(async (tx) => {
      const w = await world(tx);
      const viewer = w.fixtures.fixtures.caJ.viewer as AuthenticatedViewer;
      await expect(
        resyncStudentCodeforcesAction(
          { studentId: w.studentId },
          probeDeps({ tx, fixtures: w.fixtures, viewer }),
        ),
      ).rejects.toBeInstanceOf(NotFoundError);
      const scope = await scopeFor(viewer, "students", "read", { db: tx });
      await expect(getCodeforcesCard(scope, w.studentId, tx)).rejects.toBeInstanceOf(NotFoundError);
      expect(
        await tx
          .select()
          .from(schema.auditLog)
          .where(eq(schema.auditLog.action, "codeforces.resync")),
      ).toHaveLength(0);
    }));
  it("soft validation creates pending state and a transactional job; replacement archives metrics; unlink clears the card", () =>
    withAuthzRollback(async (tx) => {
      const w = await world(tx);
      expect(await getCodeforcesCard(w.scope, w.studentId, tx)).toMatchObject({
        state: "pending_first_sync",
        metrics: null,
      });
      await recordAdapterResult(tx, {
        externalAccountId: w.account.id,
        result: metricsResult({
          rating: 1200,
          maxRankTitle: "expert",
          lastContestDelta: -12,
          solvedTotal: 0,
        }),
        adapterVersion: "test",
      });
      expect(await getCodeforcesCard(w.scope, w.studentId, tx)).toMatchObject({
        state: "ok",
        metrics: { rating: 1200, solvedTotal: 0, contestsCount: null },
      });
      await setOwnHandle(w.scope, tx, { platform: "codeforces", input: "demo_cf_replaced" });
      expect(await getCodeforcesCard(w.scope, w.studentId, tx)).toMatchObject({
        state: "pending_first_sync",
        metrics: null,
      });
      const history = await tx
        .select()
        .from(schema.codingMetricsHistory)
        .where(eq(schema.codingMetricsHistory.studentId, w.studentId));
      expect(history.length).toBeGreaterThanOrEqual(2);
      await unlinkOwnHandle(w.scope, tx, { platform: "codeforces" });
      expect(await getCodeforcesCard(w.scope, w.studentId, tx)).toMatchObject({
        state: "not_linked",
        metrics: null,
      });
    }));
  it("a definitive invalid handle is rejected without replacing the old account or metrics", () =>
    withAuthzRollback(async (tx) => {
      const w = await world(tx);
      vi.mocked(validateCodeforcesLink).mockResolvedValueOnce("not_found");
      await expect(
        setOwnHandle(w.scope, tx, { platform: "codeforces", input: "demo_cf_invalid" }),
      ).rejects.toMatchObject({ code: "handle_not_found" });
      expect(await getCodeforcesCard(w.scope, w.studentId, tx)).toMatchObject({
        handle: w.account.handle,
      });
    }));
  it("onboarding completion invokes the transaction-bound first-sync hook", () =>
    withAuthzRollback(async (tx) => {
      const w = await world(tx);
      await tx
        .update(schema.studentProfile)
        .set({ profileCompletedAt: null })
        .where(eq(schema.studentProfile.studentId, w.studentId));
      await finishOnboardingAction(
        {},
        probeDeps({
          tx,
          fixtures: w.fixtures,
          viewer: { ...w.viewer, student: { ...w.viewer.student!, profileComplete: false } },
        }),
      );
      const [state] = await tx
        .select()
        .from(schema.platformSyncState)
        .where(eq(schema.platformSyncState.externalAccountId, w.account.id));
      expect(state?.status).toBe("pending_first_sync");
    }));
});
