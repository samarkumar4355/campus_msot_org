// Prompt 10.3 integration tests: onboarding steps, conflicts, finish (profile_completed_at, the
// typed first-sync hook), the members-projector preview, and the gate rule end to end.
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";

import { schema, type Executor } from "@campus-msot/db";
import { makeBatch, makeCampus, makeStudent, makeUser } from "@campus-msot/db/test-fixtures";
import { withRollback } from "@campus-msot/db/test-harness";

import {
  computeProfileComplete,
  ProfileIncompleteError,
  scopeFor,
  ValidationError,
  type AuthenticatedViewer,
} from "../authz";
import { setOwnHandle } from "./external-accounts";
import {
  finishOnboarding,
  getOwnMemberPreview,
  getOwnProfileSnapshot,
  saveOnboardingOptional,
  saveOnboardingRequired,
} from "./onboarding";
import { RuleViolationError } from "./rules";

async function seed(db: Executor) {
  const c = await makeCampus(db, {
    slug: "onb-g",
    name: "Onboarding G",
    settings: { tracks: ["Full-stack", "Data"] },
  });
  const b = await makeBatch(db, c.id, { startYear: 2026, endYear: 2030, label: "2026–2030" });
  const mk = async (rollNo: string) => {
    const u = await makeUser(db, {
      name: rollNo,
      email: `${rollNo.toLowerCase()}@students.mirai.test`,
      status: "active",
    });
    const s = await makeStudent(db, c.id, {
      userId: u.id,
      rollNo,
      fullName: rollNo.endsWith("A") ? "DEMO Person Alpha" : "DEMO Person Beta",
      officialEmail: `${rollNo.toLowerCase()}@students.mirai.test`,
      phone: null,
      status: "active",
      activatedAt: new Date(),
    });
    await db.insert(schema.studentProfile).values({ studentId: s.id });
    await db.insert(schema.enrolment).values({
      studentId: s.id,
      batchId: b.id,
      startsOn: "2026-07-01",
      isActive: true,
      reason: "admission",
    });
    const viewer: AuthenticatedViewer = {
      authenticated: true,
      userId: u.id,
      email: u.email,
      name: rollNo,
      emailVerified: true,
      twoFactorEnabled: false,
      session: { id: "s", createdAt: new Date(), lastActiveAt: new Date(), reauthAt: new Date() },
      grants: [],
      student: {
        id: s.id,
        campusId: c.id,
        rollNo,
        status: "active",
        batchId: b.id,
        sectionId: null,
        profileComplete: false,
      },
    };
    return { student: s, viewer, scope: await scopeFor(viewer, "profile", "write", { db }) };
  };
  return { campus: c, batch: b, a: await mk("ONB-A"), b2: await mk("ONB-B") };
}

const REQUIRED = {
  github: "https://github.com/demo-onb-a",
  linkedin: "linkedin.com/in/demo-onb-a",
  resumeUrl: "https://drive.google.com/file/d/demo/view?usp=sharing&utm_source=x",
  leetcode: "leetcode.com/u/demo_onb_a/",
};

describe("onboarding wizard (Prompt 10.3, P10-AC-3)", () => {
  it("step 1 validates every field on the server before writing anything", () =>
    withRollback(async (tx) => {
      const w = await seed(tx);
      const error = await saveOnboardingRequired(w.a.scope, tx, {
        github: "https://gitlab.com/demo",
        linkedin: "",
        resumeUrl: "http://insecure.example/cv.pdf",
        leetcode: "leetcode.com/problems/two-sum",
      }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ValidationError);
      expect((error as ValidationError).issues.map((i) => i.path).sort()).toEqual(
        ["github", "leetcode", "linkedin", "resumeUrl"].sort(),
      );
      const snapshot = await getOwnProfileSnapshot(w.a.scope, tx);
      expect(snapshot.handles).toEqual([]);
      expect(snapshot.missingRequired).toEqual(["GitHub", "LinkedIn", "Resume URL", "LeetCode"]);
    }));

  it("step 1 refuses a taken handle without writing the other fields and flags it for admins", () =>
    withRollback(async (tx) => {
      const w = await seed(tx);
      await setOwnHandle(w.b2.scope, tx, { platform: "leetcode", input: "demo_onb_a" });
      const result = await saveOnboardingRequired(w.a.scope, tx, REQUIRED);
      expect(result).toMatchObject({
        status: "conflict",
        conflicts: ["leetcode"],
        message: "This handle is already linked. Contact your campus admin.",
      });
      const snapshot = await getOwnProfileSnapshot(w.a.scope, tx);
      expect(snapshot.handles).toEqual([]);
      expect(snapshot.profile.resumeUrl).toBeNull();
      expect(await tx.select().from(schema.handleConflict)).toHaveLength(1);
    }));

  it("steps 1–3: saves, previews through the members projector and finishes (profile_completed_at, hook once)", () =>
    withRollback(async (tx) => {
      const w = await seed(tx);
      const saved = await saveOnboardingRequired(w.a.scope, tx, REQUIRED);
      expect(saved).toMatchObject({ status: "saved", resumeWarning: null });

      // Finishing is refused only for missing items; the four links are now present.
      const optional = await saveOnboardingOptional(w.a.scope, tx, {
        codeforces: "demo_cf_a",
        codechef: null,
        gfg: null,
        hackerrank: null,
        portfolioUrl: "https://demo-onb-a.example.dev",
        bio: "DEMO bio",
        skills: "TypeScript, SQL, typescript",
        track: "data",
        phone: "9876543210",
      });
      expect(optional.status).toBe("saved");
      const snapshot = await getOwnProfileSnapshot(w.a.scope, tx);
      expect(snapshot).toMatchObject({
        missingRequired: [],
        completionPercent: 100,
        phone: "+919876543210",
        profile: {
          skills: ["TypeScript", "SQL"],
          track: "Data",
          resumeUrl: "https://drive.google.com/file/d/demo/view?usp=sharing",
        },
      });
      expect(snapshot.handles.map((h) => h.platform)).toEqual([
        "github",
        "linkedin",
        "leetcode",
        "codeforces",
      ]);

      // Preview: members audience only. No email, phone or roll number; resume only with opt-in.
      const preview = await getOwnMemberPreview(w.a.scope, tx);
      const text = JSON.stringify(preview);
      for (const secret of ["onb-a@students.mirai.test", "+919876543210", "ONB-A"]) {
        expect(text).not.toContain(secret);
      }
      expect(preview.links.map((l) => l.label)).toEqual([
        "GitHub",
        "LinkedIn",
        "LeetCode",
        "Codeforces",
        "Portfolio",
      ]);
      const shared = await getOwnMemberPreview(w.a.scope, tx, { shareResumeWithMembers: true });
      expect(shared.links.at(-1)).toEqual({
        label: "Resume",
        url: "https://drive.google.com/file/d/demo/view?usp=sharing",
      });

      const enqueueFirstSync = vi.fn(() => Promise.resolve());
      const done = await finishOnboarding(
        w.a.scope,
        tx,
        { shareResumeWithMembers: true },
        { enqueueFirstSync },
      );
      expect(done.firstCompletion).toBe(true);
      expect(enqueueFirstSync).toHaveBeenCalledTimes(1);
      expect(enqueueFirstSync).toHaveBeenCalledWith({
        studentId: w.a.student.id,
        platforms: ["github", "linkedin", "leetcode", "codeforces"],
      });
      const again = await finishOnboarding(
        w.a.scope,
        tx,
        { shareResumeWithMembers: false },
        { enqueueFirstSync },
      );
      expect(again).toMatchObject({ firstCompletion: false, completedAt: done.completedAt });
      expect(enqueueFirstSync).toHaveBeenCalledTimes(1);

      // The gate rule now opens: every required field and profile_completed_at.
      const [profile] = await tx
        .select()
        .from(schema.studentProfile)
        .where(eq(schema.studentProfile.studentId, w.a.student.id));
      expect(
        computeProfileComplete({
          fullName: w.a.student.fullName,
          officialEmail: w.a.student.officialEmail,
          campusId: w.campus.id,
          rollNo: w.a.student.rollNo,
          batchId: w.batch.id,
          status: "active",
          githubUrl: profile?.githubUrl,
          linkedinUrl: profile?.linkedinUrl,
          resumeUrl: profile?.resumeUrl,
          leetcodeHandle: "demo_onb_a",
          profileCompletedAt: profile?.profileCompletedAt,
        }),
      ).toBe(true);
    }));

  it("finish is refused while a required item is missing; step 2 rejects bad optional values", () =>
    withRollback(async (tx) => {
      const w = await seed(tx);
      await expect(
        finishOnboarding(w.a.scope, tx, { shareResumeWithMembers: false }),
      ).rejects.toBeInstanceOf(RuleViolationError);

      const error = await saveOnboardingOptional(w.a.scope, tx, {
        codeforces: "https://github.com/x",
        bio: "x".repeat(601),
        skills: Array.from({ length: 31 }, (_, i) => `skill${i}`).join(","),
        track: "Gardening",
        phone: "12345",
        portfolioUrl: "javascript:alert(1)",
      }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ValidationError);
      expect((error as ValidationError).issues.map((i) => i.path).sort()).toEqual(
        ["bio", "codeforces", "phone", "portfolioUrl", "skills", "track"].sort(),
      );
    }));

  it("an incomplete student is refused by member scopes (the server-side gate) but not by the profile scope", () =>
    withRollback(async (tx) => {
      const w = await seed(tx);
      await expect(scopeFor(w.a.viewer, "readiness", "read", { db: tx })).rejects.toBeInstanceOf(
        ProfileIncompleteError,
      );
      await expect(scopeFor(w.a.viewer, "leaderboards", "read", { db: tx })).rejects.toBeInstanceOf(
        ProfileIncompleteError,
      );
      await expect(scopeFor(w.a.viewer, "profile", "read", { db: tx })).resolves.toBeTruthy();
      await expect(scopeFor(w.a.viewer, "practice", "read", { db: tx })).resolves.toBeTruthy();
    }));
});
