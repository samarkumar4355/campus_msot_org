import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema } from "@campus-msot/db";
import { makeBatch, makeCampus, makeStudent, makeUser } from "@campus-msot/db/test-fixtures";
import { withRollback } from "@campus-msot/db/test-harness";

import { ForbiddenError, scopeFor, type AuthenticatedViewer } from "../authz";
import { assertNoForbiddenKeys } from "../authz/testing";
import { PROFILE_SLUG_PATTERN } from "../profiles";
import { setSetting } from "../settings";
import { getDirectoryFilterOptions, listDirectory } from "./directory";
import { regenerateOwnProfileSlug } from "./onboarding";
import { RuleViolationError } from "./rules";

function viewerFor(opts: {
  userId: string;
  email: string;
  name: string;
  studentId: string;
  campusId: string;
  batchId: string;
  rollNo: string;
}): AuthenticatedViewer {
  return {
    authenticated: true,
    userId: opts.userId,
    email: opts.email,
    name: opts.name,
    emailVerified: true,
    twoFactorEnabled: false,
    session: {
      id: `sess-${opts.studentId}`,
      createdAt: new Date(),
      lastActiveAt: null,
      reauthAt: null,
    },
    student: {
      id: opts.studentId,
      campusId: opts.campusId,
      rollNo: opts.rollNo,
      status: "active",
      batchId: opts.batchId,
      sectionId: null,
      profileComplete: true,
    },
    grants: [],
  };
}

const FORBIDDEN_MEMBER_KEYS = [
  "rollNo",
  "roll_no",
  "officialEmail",
  "email",
  "phone",
  "userId",
  "resumeUrl",
  "cgpa",
  "activeBacklogs",
  "attendancePct",
  "tenthPct",
  "twelfthPct",
  "privateNote",
  "mentorRating",
  "pendingItems",
  "deactivationReason",
] as const;

describe("student directory & profile slugs (Prompt 20.3)", () => {
  it("enforces cross-campus on/off, excludes inactive students, supports trigram search & filters, and enforces forbiddenKeys", () =>
    withRollback(async (db) => {
      const campusG = await makeCampus(db, { slug: "dir-g", name: "Ghaziabad" });
      const campusJ = await makeCampus(db, { slug: "dir-j", name: "Jaipur" });
      const batchG = await makeBatch(db, campusG.id, { startYear: 2025, label: "2025–2029" });
      const batchJ = await makeBatch(db, campusJ.id, { startYear: 2025, label: "2025–2029" });

      const userViewer = await makeUser(db, { status: "active", emailVerified: true });
      const stuViewer = await makeStudent(db, campusG.id, {
        fullName: "Aarav Sharma",
        rollNo: "DIR-ROLL-001",
        officialEmail: "aarav.dir@students.mirai.test",
        phone: "+919000000001",
        status: "active",
        userId: userViewer.id,
        activatedAt: new Date(),
      });
      await db.insert(schema.enrolment).values({
        studentId: stuViewer.id,
        batchId: batchG.id,
        startsOn: "2025-08-01",
        isActive: true,
        reason: "admission",
      });
      await db.insert(schema.studentProfile).values({
        studentId: stuViewer.id,
        track: "Systems",
        skills: ["Rust", "PostgreSQL"],
        githubUrl: "https://github.com/aarav-dir",
        linkedinUrl: "https://www.linkedin.com/in/aarav-dir",
        resumeUrl: "https://drive.example.test/aarav-resume.pdf",
        shareResumeWithMembers: true,
        profileCompletedAt: new Date(),
      });

      const stuJ = await makeStudent(db, campusJ.id, {
        fullName: "Neha Kulkarni",
        rollNo: "DIR-ROLL-002",
        officialEmail: "neha.dir@students.mirai.test",
        phone: "+919000000002",
        status: "active",
        activatedAt: new Date(),
      });
      await db.insert(schema.enrolment).values({
        studentId: stuJ.id,
        batchId: batchJ.id,
        startsOn: "2025-08-01",
        isActive: true,
        reason: "admission",
      });
      await db.insert(schema.studentProfile).values({
        studentId: stuJ.id,
        track: "Full-stack",
        skills: ["TypeScript", "React"],
        githubUrl: "https://github.com/neha-dir",
        profileCompletedAt: new Date(),
      });
      await db.insert(schema.externalAccount).values({
        studentId: stuJ.id,
        platform: "codeforces",
        handle: "neha_cf",
        handleNormalized: "neha_cf",
        profileUrl: "https://codeforces.com/profile/neha_cf",
      });

      for (const status of ["inactive", "graduated", "invited", "transferred"] as const) {
        const inactive = await makeStudent(db, campusG.id, {
          fullName: `Hidden ${status}`,
          status,
        });
        await db.insert(schema.studentProfile).values({
          studentId: inactive.id,
          track: "Systems",
          skills: ["Rust"],
        });
      }

      const viewer = viewerFor({
        userId: userViewer.id,
        email: userViewer.email,
        name: stuViewer.fullName,
        studentId: stuViewer.id,
        campusId: campusG.id,
        batchId: batchG.id,
        rollNo: stuViewer.rollNo,
      });

      // Default: crossCampus = true -> sees both active students across campuses, never inactive.
      const crossScope = await scopeFor(viewer, "directory", "read", { db, studentContext: true });
      const crossRes = await listDirectory(crossScope, {}, db);
      const crossIds = crossRes.rows.map((r) => r.id);
      expect(crossIds).toContain(stuViewer.id);
      expect(crossIds).toContain(stuJ.id);
      expect(crossRes.rows.some((r) => r.fullName?.startsWith("Hidden"))).toBe(false);
      assertNoForbiddenKeys(crossRes.rows, FORBIDDEN_MEMBER_KEYS, "directory cross-campus");

      // Generated slugs are present, match pattern, and never expose rollNo/email.
      for (const card of crossRes.rows) {
        expect(card.profileSlug).toMatch(PROFILE_SLUG_PATTERN);
      }
      const serialized = JSON.stringify(crossRes.rows);
      expect(serialized).not.toContain("DIR-ROLL-001");
      expect(serialized).not.toContain("aarav.dir@students.mirai.test");
      expect(serialized).not.toContain("+919000000001");

      // Trigram fuzzy search on name and skills.
      const fuzzyName = await listDirectory(crossScope, { q: "Aarv Shrma" }, db);
      expect(fuzzyName.rows.map((r) => r.id)).toContain(stuViewer.id);

      const fuzzySkill = await listDirectory(crossScope, { q: "Typescrpt" }, db);
      expect(fuzzySkill.rows.map((r) => r.id)).toContain(stuJ.id);

      // Filters: batch, track, skills, linked platform, campus.
      expect(
        (await listDirectory(crossScope, { batchId: batchJ.id }, db)).rows.map((r) => r.id),
      ).toEqual([stuJ.id]);
      expect(
        (await listDirectory(crossScope, { track: "Systems" }, db)).rows.map((r) => r.id),
      ).toEqual([stuViewer.id]);
      expect(
        (await listDirectory(crossScope, { skills: "PostgreSQL" }, db)).rows.map((r) => r.id),
      ).toEqual([stuViewer.id]);
      expect(
        (await listDirectory(crossScope, { platform: "codeforces" }, db)).rows.map((r) => r.id),
      ).toEqual([stuJ.id]);
      expect(
        (await listDirectory(crossScope, { campusId: campusJ.id }, db)).rows.map((r) => r.id),
      ).toEqual([stuJ.id]);

      // Cross-campus OFF -> only own campus returned; requesting another campus throws ForbiddenError.
      await setSetting(db, "directory.crossCampus", false);
      const localScope = await scopeFor(viewer, "directory", "read", { db, studentContext: true });
      const localRes = await listDirectory(localScope, {}, db);
      expect(localRes.crossCampusAllowed).toBe(false);
      expect(localRes.rows.map((r) => r.id)).toEqual([stuViewer.id]);
      await expect(
        scopeFor(viewer, "directory", "read", {
          db,
          studentContext: true,
          requestedCampusId: campusJ.id,
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(listDirectory(localScope, { campusId: campusJ.id }, db)).rejects.toBeInstanceOf(
        ForbiddenError,
      );

      const filterOpts = await getDirectoryFilterOptions(localScope, {}, db);
      expect(filterOpts.crossCampusAllowed).toBe(false);
      expect(filterOpts.campuses).toEqual([]);

      await setSetting(db, "privacy.fieldAudience", { "batch.label": "super_admin" });
      expect((await listDirectory(localScope, {}, db)).rows[0]?.batchLabel).toBeNull();
      expect((await getDirectoryFilterOptions(localScope, {}, db)).batches).toEqual([]);

      await setSetting(db, "privacy.fieldAudience", { "student_profile.githubUrl": "super_admin" });
      expect((await listDirectory(crossScope, { platform: "github" }, db)).rows).toEqual([]);

      await setSetting(db, "privacy.fieldAudience", {});
      await db.insert(schema.fieldVisibilityOverride).values([
        { studentId: stuViewer.id, fieldKey: "student_profile.skills", audience: "super_admin" },
        { studentId: stuViewer.id, fieldKey: "student_profile.track", audience: "super_admin" },
      ]);
      expect((await listDirectory(localScope, { q: "PostgreSQL" }, db)).rows).toEqual([]);
      expect((await listDirectory(localScope, { skills: "Rust" }, db)).rows).toEqual([]);
      expect((await listDirectory(localScope, { track: "Systems" }, db)).rows).toEqual([]);
      const privateOptions = await getDirectoryFilterOptions(localScope, {}, db);
      expect(privateOptions.skills).toEqual([]);
      expect(privateOptions.tracks).toEqual([]);

      // HQ narrowing hides skills from cards and from skill search immediately.
      await setSetting(db, "privacy.fieldAudience", {
        "student_profile.skills": "campus_admin_student",
      });
      const narrowed = await listDirectory(localScope, {}, db);
      expect(narrowed.rows[0]?.skills).toEqual([]);
      const hiddenSkillSearch = await listDirectory(localScope, { skills: "Rust" }, db);
      expect(hiddenSkillSearch.rows).toEqual([]);

      await setSetting(db, "privacy.fieldAudience", {
        "student.id": "super_admin",
        "student.campusId": "super_admin",
        "student_profile.profileSlug": "super_admin",
        "enrolment.batchId": "super_admin",
      });
      const identifiersHidden = await listDirectory(crossScope, {}, db);
      expect(
        identifiersHidden.rows.every((row) => row.id === null && row.profileSlug === null),
      ).toBe(true);
      const hiddenOptions = await getDirectoryFilterOptions(crossScope, {}, db);
      expect(hiddenOptions.campuses).toEqual([]);
      expect(hiddenOptions.batches).toEqual([]);
    }));

  it("paginates 24 cards per page and allows slug regeneration once only", () =>
    withRollback(async (db) => {
      const campus = await makeCampus(db, { slug: "dir-page", name: "Page Campus" });
      const batch = await makeBatch(db, campus.id, { startYear: 2025, label: "2025–2029" });
      const user = await makeUser(db, { status: "active", emailVerified: true });

      let firstStudentId = "";
      let firstRollNo = "";
      for (let i = 1; i <= 26; i++) {
        const s = await makeStudent(db, campus.id, {
          fullName: `Paged Student ${String(i).padStart(2, "0")}`,
          status: "active",
          userId: i === 1 ? user.id : null,
          activatedAt: new Date(),
        });
        if (i === 1) {
          firstStudentId = s.id;
          firstRollNo = s.rollNo;
        }
        await db.insert(schema.enrolment).values({
          studentId: s.id,
          batchId: batch.id,
          startsOn: "2025-08-01",
          isActive: true,
          reason: "admission",
        });
        await db.insert(schema.studentProfile).values({
          studentId: s.id,
          profileCompletedAt: new Date(),
        });
      }

      const viewer = viewerFor({
        userId: user.id,
        email: user.email,
        name: "Paged Student 01",
        studentId: firstStudentId,
        campusId: campus.id,
        batchId: batch.id,
        rollNo: firstRollNo,
      });

      const dirScope = await scopeFor(viewer, "directory", "read", { db, studentContext: true });
      const page1 = await listDirectory(dirScope, { campusId: campus.id, page: 1 }, db);
      const page2 = await listDirectory(dirScope, { campusId: campus.id, page: 2 }, db);
      expect(page1.pageSize).toBe(24);
      expect(page1.total).toBe(26);
      expect(page1.rows).toHaveLength(24);
      expect(page2.rows).toHaveLength(2);

      // Slug regeneration once.
      const ownScope = await scopeFor(viewer, "profile", "write", { db });
      const [beforeProfile] = await db
        .select()
        .from(schema.studentProfile)
        .where(eq(schema.studentProfile.studentId, firstStudentId));
      const regen = await regenerateOwnProfileSlug(ownScope, db);
      expect(regen.beforeSlug).toBe(beforeProfile!.profileSlug);
      expect(regen.afterSlug).not.toBe(regen.beforeSlug);
      expect(regen.afterSlug).toMatch(/^paged-student-[a-z0-9]{4}$/);

      await expect(regenerateOwnProfileSlug(ownScope, db)).rejects.toBeInstanceOf(
        RuleViolationError,
      );
    }));
});
