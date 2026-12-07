import { and, eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";

import { scopeFor, ValidationError, type AuthenticatedViewer } from "@campus-msot/core/authz";
import {
  assertNoForbiddenKeys,
  schema,
  seedAuthzFixtures,
  withAuthzRollback,
} from "@campus-msot/core/authz/testing";
import { getOwnMemberPreview, getOwnProfileSnapshot, setOwnHandle } from "@campus-msot/core/dal";
import { hashRateLimitKey } from "@campus-msot/core/ratelimit";

import { probeDeps } from "./hq-probes";

import { initialFormState } from "@/lib/form-state";
import { linkOwnHandleAction } from "@/lib/handle-actions";
import { saveOnboardingOptionalAction } from "@/lib/onboarding-actions";
import { saveProfileAction, saveProfileFormAction } from "@/lib/profile-actions";

const PROFILE = {
  github: "demo-profile-gh",
  linkedin: "linkedin.com/in/demo-profile-li",
  leetcode: "demo_profile_lc",
  resumeUrl: "https://drive.google.com/file/d/demo-profile/view",
  bio: "DEMO saved profile",
  skills: "TypeScript, SQL",
};

function studentViewer(viewer: unknown): AuthenticatedViewer {
  if (
    !viewer ||
    typeof viewer !== "object" ||
    !("authenticated" in viewer) ||
    viewer.authenticated !== true
  )
    throw new Error("Expected authenticated fixture");
  return viewer as AuthenticatedViewer;
}

describe("Edit Profile acceptance gates (10.4)", () => {
  it("AC-PROF-01: locked-field tampering is rejected by the real action and leaves every profile/roster row unchanged", () =>
    withAuthzRollback(async (tx) => {
      const fixtures = await seedAuthzFixtures(tx);
      const viewer = fixtures.fixtures.stuG1.viewer;
      const deps = probeDeps({ tx, fixtures, viewer });
      const before = {
        students: await tx.select().from(schema.student),
        enrolments: await tx.select().from(schema.enrolment),
        profiles: await tx.select().from(schema.studentProfile),
        handles: await tx.select().from(schema.externalAccount),
      };
      for (const key of [
        "roll_no",
        "campus_id",
        "rollNo",
        "campusId",
        "fullName",
        "officialEmail",
        "batchId",
        "sectionId",
        "academicData",
        "adminRole",
        "reviewState",
        "mentorRating",
      ]) {
        await expect(
          saveProfileAction({ ...PROFILE, [key]: "tampered" }, deps),
        ).rejects.toBeInstanceOf(ValidationError);
      }
      const form = new FormData();
      for (const [key, value] of Object.entries(PROFILE)) form.set(key, value);
      form.set("roll_no", "tampered");
      expect(await saveProfileFormAction(initialFormState, form)).toMatchObject({
        status: "error",
      });
      expect({
        students: await tx.select().from(schema.student),
        enrolments: await tx.select().from(schema.enrolment),
        profiles: await tx.select().from(schema.studentProfile),
        handles: await tx.select().from(schema.externalAccount),
      }).toEqual(before);
    }));

  it("AC-AUTH-04: adds Codeforces after completion; member preview respects persisted sharing and narrowing without private data", () =>
    withAuthzRollback(async (tx) => {
      const fixtures = await seedAuthzFixtures(tx);
      const viewer = studentViewer(fixtures.fixtures.stuG1.viewer);
      const deps = probeDeps({ tx, fixtures, viewer });
      const scope = await scopeFor(viewer, "profile", "read", { db: tx });
      const before = await getOwnProfileSnapshot(scope, tx);
      expect(before.profile.profileCompletedAt).toBeInstanceOf(Date);
      expect(before.handles.some((handle) => handle.platform === "codeforces")).toBe(false);
      const input = {
        ...PROFILE,
        codeforces: "demo_later_cf",
        interests: "Databases, Accessibility",
        otherLinks: "Blog | https://blog.example.test/?utm_source=demo",
        shareResumeWithMembers: true,
      };
      expect(await saveProfileAction(input, deps)).toMatchObject({ status: "saved" });
      const snapshot = await getOwnProfileSnapshot(scope, tx);
      expect(snapshot.profile.profileCompletedAt).toEqual(before.profile.profileCompletedAt);
      expect(snapshot.handles).toContainEqual(
        expect.objectContaining({
          platform: "codeforces",
          url: "https://codeforces.com/profile/demo_later_cf",
        }),
      );
      expect(
        snapshot.handles.find((handle) => handle.platform === "github")?.ownershipVerified,
      ).toBe(false);
      expect(
        await tx
          .select()
          .from(schema.fieldVisibilityOverride)
          .where(eq(schema.fieldVisibilityOverride.studentId, snapshot.studentId)),
      ).toEqual([
        expect.objectContaining({ fieldKey: "student_profile.resumeUrl", audience: "members" }),
      ]);
      const preview = await getOwnMemberPreview(scope, tx);
      assertNoForbiddenKeys(
        preview,
        [
          "email",
          "officialEmail",
          "phone",
          "rollNo",
          "roll_no",
          "campus_id",
          "academicData",
          "mentorRating",
          "reviewState",
        ],
        "member preview",
      );
      for (const secret of [viewer.email, before.roster.rollNo])
        expect(JSON.stringify(preview)).not.toContain(secret);
      expect(preview.links).toContainEqual({ label: "Resume", url: PROFILE.resumeUrl });
      expect(preview.links).toContainEqual({ label: "Blog", url: "https://blog.example.test/" });
      expect(preview.interests).toEqual(["Databases", "Accessibility"]);
      await saveProfileAction(
        {
          ...input,
          shareResumeWithMembers: false,
          fieldVisibility: [{ fieldKey: "student_profile.bio", audience: "super_admin" }],
        },
        deps,
      );
      const hidden = await getOwnMemberPreview(scope, tx);
      expect(hidden.bio).toBeNull();
      expect(hidden.links.some((link) => link.label === "Resume")).toBe(false);
      await saveProfileAction(
        {
          ...input,
          fieldVisibility: [
            { fieldKey: "student_profile.resumeUrl", audience: "super_admin" },
            { fieldKey: "student.campusId", audience: "super_admin" },
            { fieldKey: "external_account.profileUrl", audience: "super_admin" },
          ],
        },
        deps,
      );
      const narrowed = await getOwnMemberPreview(scope, tx);
      expect(narrowed.campusLabel).toBe("");
      expect(narrowed.links.map((link) => link.label)).not.toContain("Resume");
      expect(narrowed.links.map((link) => link.label)).not.toContain("GitHub");
      expect(narrowed.links.map((link) => link.label)).not.toContain("Codeforces");
      const beforeDenied = await getOwnProfileSnapshot(scope, tx);
      for (const fieldKey of [
        "student.officialEmail",
        "student.phone",
        "student.rollNo",
        "student_profile.shareResumeWithMembers",
        "unknown.field",
      ]) {
        await expect(
          saveProfileAction(
            { ...input, fieldVisibility: [{ fieldKey, audience: "members" }] },
            deps,
          ),
        ).rejects.toBeInstanceOf(ValidationError);
      }
      await expect(
        saveProfileAction(
          {
            ...input,
            fieldVisibility: [{ fieldKey: "student_profile.bio", audience: "anonymous" }],
          },
          deps,
        ),
      ).rejects.toBeInstanceOf(ValidationError);
      expect(await getOwnProfileSnapshot(scope, tx)).toEqual(beforeDenied);
    }));

  it("validates limits, links and duplicate handles before changing any profile fields", () =>
    withAuthzRollback(async (tx) => {
      const fixtures = await seedAuthzFixtures(tx);
      const viewer = studentViewer(fixtures.fixtures.stuG1.viewer);
      const deps = probeDeps({ tx, fixtures, viewer });
      const scope = await scopeFor(viewer, "profile", "write", { db: tx });
      const before = await getOwnProfileSnapshot(scope, tx);
      for (const invalid of [
        { bio: "x".repeat(601) },
        { skills: Array.from({ length: 31 }, (_, i) => `Skill ${i}`).join(",") },
        {
          otherLinks: Array.from({ length: 6 }, (_, i) => ({
            label: `Link ${i}`,
            url: "https://example.test",
          })),
        },
        { otherLinks: "Bad | javascript:alert(1)" },
        { codeforces: "https://github.com/demo" },
      ]) {
        await expect(saveProfileAction({ ...PROFILE, ...invalid }, deps)).rejects.toBeInstanceOf(
          ValidationError,
        );
      }
      expect(await getOwnProfileSnapshot(scope, tx)).toEqual(before);
      const other = studentViewer(fixtures.fixtures.stuG2.viewer);
      const otherScope = await scopeFor(other, "profile", "write", { db: tx });
      await setOwnHandle(otherScope, tx, { platform: "codeforces", input: "demo_taken_cf" });
      expect(
        await saveProfileAction({ ...PROFILE, codeforces: "demo_taken_cf" }, deps),
      ).toMatchObject({ status: "conflict", conflicts: ["codeforces"] });
      expect(await getOwnProfileSnapshot(scope, tx)).toEqual(before);
      expect(
        await tx
          .select()
          .from(schema.handleConflict)
          .where(eq(schema.handleConflict.claimantStudentId, before.studentId)),
      ).toHaveLength(1);
    }));

  it("allows 30 saves per student per hour; rejects save 31 without DB changes, isolates students and reopens next hour", () =>
    withAuthzRollback(async (tx) => {
      const fixtures = await seedAuthzFixtures(tx);
      const viewer = studentViewer(fixtures.fixtures.stuG1.viewer);
      const deps = probeDeps({ tx, fixtures, viewer });
      const scope = await scopeFor(viewer, "profile", "read", { db: tx });
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(new Date("2026-11-27T10:10:00Z"));
        for (let i = 0; i < 30; i++)
          expect(await saveProfileAction(PROFILE, deps)).toMatchObject({ status: "saved" });
        const before = await getOwnProfileSnapshot(scope, tx);
        await expect(
          saveProfileAction({ ...PROFILE, bio: "Should not be stored" }, deps),
        ).rejects.toMatchObject({ code: "profile_rate_limited" });
        await expect(
          linkOwnHandleAction({ platform: "codeforces", input: "demo_over_limit" }, deps),
        ).rejects.toMatchObject({ code: "profile_rate_limited" });
        await expect(
          saveOnboardingOptionalAction({ bio: "Bypass attempt" }, deps),
        ).rejects.toMatchObject({ code: "profile_rate_limited" });
        expect(await getOwnProfileSnapshot(scope, tx)).toEqual(before);
        const [bucket] = await tx
          .select()
          .from(schema.rateLimitBucket)
          .where(
            eq(schema.rateLimitBucket.key, hashRateLimitKey("profile-save", before.studentId)),
          );
        expect(bucket?.count).toBe(30);
        const other = fixtures.fixtures.stuG2.viewer;
        expect(
          await saveProfileAction(
            { ...PROFILE, github: "demo-other-gh", leetcode: "demo_other_lc" },
            probeDeps({ tx, fixtures, viewer: other }),
          ),
        ).toMatchObject({ status: "saved" });
        vi.setSystemTime(new Date("2026-11-27T11:10:00Z"));
        expect(await saveProfileAction(PROFILE, deps)).toMatchObject({ status: "saved" });
        expect(
          await tx
            .select()
            .from(schema.rateLimitBucket)
            .where(
              and(
                eq(schema.rateLimitBucket.key, hashRateLimitKey("profile-save", before.studentId)),
                eq(schema.rateLimitBucket.count, 1),
              ),
            ),
        ).toHaveLength(1);
      } finally {
        vi.useRealTimers();
      }
    }));
});
