// Prompt 7.4 integration tests: allowed email domains (validation, wildcard "*.", campus hint,
// deactivate/reactivate), typed global settings via @campus-msot/core/settings, and scopeFor
// reflecting `leaderboard.studentScope` changes in the database.
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema } from "@campus-msot/db";
import { makeCampus, makeUser } from "@campus-msot/db/test-fixtures";
import { withRollback } from "@campus-msot/db/test-harness";

import { loadAuthRateLimits } from "../auth";
import { allRegisteredFields, scopeFor, ValidationError, type AuthenticatedViewer } from "../authz";
import { SETTINGS, SettingValidationError, setSetting } from "../settings";
import {
  addEmailDomain,
  getHqPrivacySettingsView,
  getHqSettingsView,
  listEmailDomains,
  parseEmailDomainInput,
  setEmailDomainActive,
  updateHqSettings,
  updatePrivacyFieldAudiences,
} from "./hq-settings";
import { getOwnMemberPreview } from "./onboarding";
import { RuleViolationError } from "./rules";

async function expectRule(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error, `expected rule ${code}`).toBeInstanceOf(RuleViolationError);
  expect((error as RuleViolationError).code).toBe(code);
}

describe("email domain validation & management (Prompt 7.4)", () => {
  it("validates bare domains and explicit leading wildcard '*.' only", () => {
    expect(parseEmailDomainInput("  Students.Mirai.EDU ")).toEqual({
      ok: true,
      domain: "students.mirai.edu",
    });
    expect(parseEmailDomainInput("*.mirai.edu")).toEqual({ ok: true, domain: "*.mirai.edu" });

    for (const bad of [
      "",
      "@students.mirai.edu",
      "https://students.mirai.edu",
      "students.mirai.edu/path",
      "localhost",
      "*students.mirai.edu",
      "*.*.mirai.edu",
      "cs.*.mirai.edu",
      "*.edu",
      `${"a".repeat(250)}.test`,
    ]) {
      expect(parseEmailDomainInput(bad).ok, bad).toBe(false);
    }
  });

  it("adds, deactivates, reactivates domains and rejects duplicates or archived campus hints", () =>
    withRollback(async (db) => {
      const hq = await makeUser(db, { status: "active", emailVerified: true });
      const campus = await makeCampus(db);
      const archived = await makeCampus(db, { status: "archived" });
      const saViewer: AuthenticatedViewer = {
        authenticated: true,
        userId: hq.id,
        email: hq.email,
        name: hq.name,
        emailVerified: true,
        twoFactorEnabled: true,
        session: { id: "s1", createdAt: new Date(), lastActiveAt: null, reauthAt: new Date() },
        grants: [{ id: "g1", role: "super_admin", campusId: null, title: null }],
      };
      const scope = await scopeFor(saViewer, "settings", "write", { db });

      await expectRule(
        addEmailDomain(db, {
          domain: "bad-hint.example.test",
          kind: "student",
          campusHintId: archived.id,
        }),
        "domain_campus_hint",
      );

      const added = await addEmailDomain(db, {
        domain: "*.dept.example.test",
        kind: "staff",
        campusHintId: campus.id,
      });
      expect(added).toMatchObject({
        domain: "*.dept.example.test",
        kind: "staff",
        active: true,
        campusHintId: campus.id,
      });

      await expectRule(
        addEmailDomain(db, {
          domain: "*.dept.example.test",
          kind: "staff",
          campusHintId: null,
        }),
        "domain_exists",
      );

      const deactivated = await setEmailDomainActive(db, { domainId: added.id, active: false });
      expect(deactivated.before.active).toBe(true);
      expect(deactivated.after.active).toBe(false);

      await expectRule(
        setEmailDomainActive(db, { domainId: added.id, active: false }),
        "domain_unchanged",
      );

      const reactivated = await setEmailDomainActive(db, { domainId: added.id, active: true });
      expect(reactivated.after.active).toBe(true);

      const list = await listEmailDomains(scope, db);
      expect(list.some((r) => r.id === added.id && r.campusHintId === campus.id)).toBe(true);
    }));
});

describe("global settings store, validation & scopeFor integration (Prompt 7.4)", () => {
  it("persists validated settings with editor metadata and updates scopeFor(leaderboards)", () =>
    withRollback(async (db) => {
      const hq = await makeUser(db, { status: "active", emailVerified: true, name: "HQ Lead" });
      const campus = await makeCampus(db);
      const saViewer: AuthenticatedViewer = {
        authenticated: true,
        userId: hq.id,
        email: hq.email,
        name: hq.name,
        emailVerified: true,
        twoFactorEnabled: true,
        session: { id: "s1", createdAt: new Date(), lastActiveAt: null, reauthAt: new Date() },
        grants: [{ id: "g1", role: "super_admin", campusId: null, title: null }],
      };
      const hqScope = await scopeFor(saViewer, "settings", "read", { db });

      const studentViewer: AuthenticatedViewer = {
        authenticated: true,
        userId: "u-stu",
        email: "stu@students.mirai.test",
        name: "Student",
        emailVerified: true,
        twoFactorEnabled: false,
        session: { id: "s2", createdAt: new Date(), lastActiveAt: null, reauthAt: null },
        student: {
          id: "stu-1",
          campusId: campus.id,
          rollNo: "R-01",
          status: "active",
          batchId: "batch-1",
          sectionId: null,
          profileComplete: true,
        },
        grants: [],
      };

      // Default is cohort.
      const cohortScope = await scopeFor(studentViewer, "leaderboards", "read", { db });
      expect(cohortScope.campusIds).toEqual([campus.id]);
      expect(cohortScope.batchIds).toEqual(["batch-1"]);

      // Update leaderboard.studentScope -> campus -> reflected immediately by scopeFor(db).
      const campusChange = await updateHqSettings(db, {
        actorUserId: hq.id,
        patch: { "leaderboard.studentScope": "campus" },
      });
      expect(campusChange).toEqual({
        keys: ["leaderboard.studentScope"],
        before: { "leaderboard.studentScope": "cohort" },
        after: { "leaderboard.studentScope": "campus" },
      });
      const campusScope = await scopeFor(studentViewer, "leaderboards", "read", { db });
      expect(campusScope.campusIds).toEqual([campus.id]);
      expect(campusScope.batchIds).toBeUndefined();

      // Update leaderboard.studentScope -> all -> reflected immediately by scopeFor(db).
      await updateHqSettings(db, {
        actorUserId: hq.id,
        patch: { "leaderboard.studentScope": "all" },
      });
      const allScope = await scopeFor(studentViewer, "leaderboards", "read", { db });
      expect(allScope.campusIds).toBe("all");
      expect(allScope.batchIds).toBeUndefined();

      // Unchanged patch is rejected cleanly.
      await expectRule(
        updateHqSettings(db, {
          actorUserId: hq.id,
          patch: { "leaderboard.studentScope": "all" },
        }),
        "settings_unchanged",
      );

      // Rate limits & staleness & security update + view metadata.
      await updateHqSettings(db, {
        actorUserId: hq.id,
        patch: {
          "sync.stalenessThresholds": { apiHours: 96, manualDays: 60 },
          "security.requireMfaForCampusAdmins": true,
          "rateLimits.auth": {
            ...SETTINGS["rateLimits.auth"].default,
            loginPerEmail: { limit: 8, windowMinutes: 30 },
          },
        },
      });
      const view = await getHqSettingsView(hqScope, db);
      expect(view["leaderboard.studentScope"]).toMatchObject({
        value: "all",
        isDefault: false,
        updatedByName: "HQ Lead",
      });
      expect(view["sync.stalenessThresholds"].value).toEqual({ apiHours: 96, manualDays: 60 });
      expect(view["security.requireMfaForCampusAdmins"].value).toBe(true);
      expect((await loadAuthRateLimits(db)).loginPerEmail).toEqual({
        limit: 8,
        windowSec: 1800,
      });

      // Zod validation rejects invalid values before writing.
      await expect(
        setSetting(db, "sync.stalenessThresholds", { apiHours: 0, manualDays: 45 }),
      ).rejects.toBeInstanceOf(SettingValidationError);
      const [row] = await db
        .select()
        .from(schema.systemSetting)
        .where(eq(schema.systemSetting.key, "sync.stalenessThresholds"));
      expect(row?.value).toEqual({ apiHours: 96, manualDays: 60 });
    }));

  it("HQ field privacy: narrowing hides fields from members immediately, overrides opt-in, and rejects widening", () =>
    withRollback(async (db) => {
      const hq = await makeUser(db, { status: "active", emailVerified: true, name: "HQ Privacy" });
      const campus = await makeCampus(db);
      const stuUser = await makeUser(db, {
        status: "active",
        emailVerified: true,
        name: "Student",
      });
      const [stuRow] = await db
        .insert(schema.student)
        .values({
          campusId: campus.id,
          rollNo: "MSOT-PRIV-001",
          fullName: "DEMO Privacy Student",
          officialEmail: "priv001@students.mirai.test",
          status: "active",
          userId: stuUser.id,
          activatedAt: new Date(),
        })
        .returning();
      await db.insert(schema.studentProfile).values({
        studentId: stuRow!.id,
        bio: "Visible bio before narrowing",
        skills: ["TypeScript", "SQL"],
        githubUrl: "https://github.com/demo-priv",
        linkedinUrl: "https://www.linkedin.com/in/demo-priv",
        resumeUrl: "https://drive.example.test/priv-resume.pdf",
        shareResumeWithMembers: true,
      });

      const saViewer: AuthenticatedViewer = {
        authenticated: true,
        userId: hq.id,
        email: hq.email,
        name: hq.name,
        emailVerified: true,
        twoFactorEnabled: true,
        session: { id: "s-sa", createdAt: new Date(), lastActiveAt: null, reauthAt: new Date() },
        grants: [{ id: "g-sa", role: "super_admin", campusId: null, title: null }],
      };
      const studentViewer: AuthenticatedViewer = {
        authenticated: true,
        userId: stuUser.id,
        email: stuUser.email,
        name: stuUser.name,
        emailVerified: true,
        twoFactorEnabled: false,
        session: { id: "s-stu", createdAt: new Date(), lastActiveAt: null, reauthAt: null },
        student: {
          id: stuRow!.id,
          campusId: campus.id,
          rollNo: stuRow!.rollNo,
          status: "active",
          batchId: null,
          sectionId: null,
          profileComplete: true,
        },
        grants: [],
      };

      const hqScope = await scopeFor(saViewer, "settings", "read", { db });
      const stuScope = await scopeFor(studentViewer, "profile", "read", { db });

      const privacyView = await getHqPrivacySettingsView(hqScope, db);
      expect(privacyView.fields).toHaveLength(allRegisteredFields().length);
      for (const field of privacyView.fields) {
        expect(field.allowedOptions).not.toContain("anonymous");
      }

      const beforePreview = await getOwnMemberPreview(stuScope, db);
      expect(beforePreview.bio).toBe("Visible bio before narrowing");
      expect(beforePreview.skills).toEqual(["TypeScript", "SQL"]);
      expect(beforePreview.links.some((l) => l.label === "Resume")).toBe(true);

      // Narrow bio and resumeUrl -> hides both from members immediately, overriding student opt-in.
      await updatePrivacyFieldAudiences(db, {
        actorUserId: hq.id,
        audiences: {
          "student_profile.bio": "campus_admin_student",
          "student_profile.resumeUrl": "campus_admin_staff",
        },
      });
      const afterPreview = await getOwnMemberPreview(stuScope, db);
      expect(afterPreview.bio).toBeNull();
      expect(afterPreview.skills).toEqual(["TypeScript", "SQL"]);
      expect(afterPreview.links.some((l) => l.label === "Resume")).toBe(false);

      // Widening past registry maxAudience or using anonymous is rejected without changing DB.
      for (const bad of [
        { "student.rollNo": "members" },
        { "student.phone": "members" },
        { "student_profile.bio": "anonymous" },
        { "campus.name": "members" },
      ]) {
        await expect(
          updatePrivacyFieldAudiences(db, { actorUserId: hq.id, audiences: bad }),
        ).rejects.toBeInstanceOf(ValidationError);
      }
      const afterRejected = await getHqPrivacySettingsView(hqScope, db);
      expect(
        afterRejected.fields.find((f) => f.fieldKey === "student_profile.bio")?.currentAudience,
      ).toBe("campus_admin_student");
    }));
});
