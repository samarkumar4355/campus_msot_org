import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema } from "@campus-msot/db";
import { makeBatch, makeCampus, makeStudent, makeUser } from "@campus-msot/db/test-fixtures";
import { withRollback } from "@campus-msot/db/test-harness";

import { ForbiddenError, NotFoundError, scopeFor, type AuthenticatedViewer } from "../authz";
import { assertNoForbiddenKeys } from "../authz/testing";
import { setSetting } from "../settings";
import { getStudentMemberProfile } from "./member-profile";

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

const AC_PROF_04_FORBIDDEN_KEYS = [
  "rollNo",
  "roll_no",
  "officialEmail",
  "email",
  "phone",
  "userId",
  "cgpa",
  "activeBacklogs",
  "attendancePct",
  "tenthPct",
  "twelfthPct",
  "readiness",
  "pendingItems",
  "notes",
  "privateNote",
  "mentorRating",
  "studentReason",
  "failureReason",
  "verifiedBy",
  "deactivationReason",
] as const;

describe("member profile view DAL (Prompt 20.4)", () => {
  it("projects all sections strictly for members, excludes pending work & private keys, and enforces HQ/opt-in visibility and DS-3/DS-4", () =>
    withRollback(async (db) => {
      const campusG = await makeCampus(db, { slug: "prof-g", name: "Ghaziabad" });
      const campusJ = await makeCampus(db, { slug: "prof-j", name: "Jaipur" });
      const batchG = await makeBatch(db, campusG.id, { startYear: 2025, label: "2025–2029" });
      const batchJ = await makeBatch(db, campusJ.id, { startYear: 2025, label: "2025–2029" });

      const userPeer = await makeUser(db, { status: "active", emailVerified: true });
      const peer = await makeStudent(db, campusG.id, {
        fullName: "Aarav Peer",
        rollNo: "PROF-PEER-01",
        officialEmail: "peer.prof@students.mirai.test",
        phone: "+919000000010",
        status: "active",
        userId: userPeer.id,
        activatedAt: new Date(),
      });
      await db.insert(schema.enrolment).values({
        studentId: peer.id,
        batchId: batchG.id,
        startsOn: "2025-08-01",
        isActive: true,
        reason: "admission",
      });

      const userTarget = await makeUser(db, { status: "active", emailVerified: true });
      const target = await makeStudent(db, campusJ.id, {
        fullName: "Neha Target",
        rollNo: "PROF-TARGET-02",
        officialEmail: "target.prof@students.mirai.test",
        phone: "+919000000020",
        status: "active",
        userId: userTarget.id,
        activatedAt: new Date(),
      });
      await db.insert(schema.enrolment).values({
        studentId: target.id,
        batchId: batchJ.id,
        startsOn: "2025-08-01",
        isActive: true,
        reason: "admission",
      });
      await db.insert(schema.studentProfile).values({
        studentId: target.id,
        bio: "Distributed systems builder.",
        track: "Full-Stack",
        skills: ["TypeScript", "PostgreSQL"],
        interests: ["Databases"],
        githubUrl: "https://github.com/neha-target",
        linkedinUrl: "https://www.linkedin.com/in/neha-target",
        portfolioUrl: "https://neha.example.test",
        resumeUrl: "https://drive.google.com/file/d/neha-resume/view",
        shareResumeWithMembers: false,
        profileCompletedAt: new Date(),
      });

      const [targetProfile] = await db
        .select({ profileSlug: schema.studentProfile.profileSlug })
        .from(schema.studentProfile)
        .where(eq(schema.studentProfile.studentId, target.id));
      const slug = targetProfile!.profileSlug;

      const [ghAcc] = await db
        .insert(schema.externalAccount)
        .values([
          {
            studentId: target.id,
            platform: "github",
            handle: "neha-target",
            handleNormalized: "neha-target",
            profileUrl: "https://github.com/neha-target",
            platformUserId: "gh-9901",
            ownershipVerifiedAt: new Date(),
          },
          {
            studentId: target.id,
            platform: "leetcode",
            handle: "neha_lc",
            handleNormalized: "neha_lc",
            profileUrl: "https://leetcode.com/u/neha_lc/",
          },
          {
            studentId: target.id,
            platform: "codeforces",
            handle: "neha_cf",
            handleNormalized: "neha_cf",
            profileUrl: "https://codeforces.com/profile/neha_cf",
          },
        ])
        .returning();

      const now = new Date();
      await db.insert(schema.platformSyncState).values({
        externalAccountId: ghAcc!.id,
        status: "fetch_failed",
        lastSuccessAt: now,
        failureReason: "rate_limited",
      });

      await db.insert(schema.codingMetricsCurrent).values({
        studentId: target.id,
        platform: "leetcode",
        rating: 1900,
        solvedTotal: 150,
        solvedEasy: 50,
        solvedMedium: 70,
        solvedHard: 30,
        problemPoints: 280,
        source: "manual",
        verifiedBy: userPeer.id,
        asOf: now,
      });

      const [ghOwnerRow] = await db
        .insert(schema.ghOwner)
        .values({
          githubId: "88001",
          login: "mirai-oss-org",
          type: "Organization",
          htmlUrl: "https://github.com/mirai-oss-org",
        })
        .returning();
      const [ghRepoRow] = await db
        .insert(schema.ghRepository)
        .values({
          githubId: "88002",
          ownerId: ghOwnerRow!.id,
          fullName: "mirai-oss-org/core-sdk",
          isFork: false,
          isPrivate: false,
          htmlUrl: "https://github.com/mirai-oss-org/core-sdk",
        })
        .returning();
      await db.insert(schema.ghPullRequest).values({
        githubId: "88003",
        nodeId: "PR_88003",
        repositoryId: ghRepoRow!.id,
        externalAccountId: ghAcc!.id,
        studentId: target.id,
        authorGithubId: "9901",
        authorLogin: "neha-target",
        authorIsBot: false,
        number: 12,
        title: "Add typed cache",
        htmlUrl: "https://github.com/mirai-oss-org/core-sdk/pull/12",
        state: "closed",
        mergedAt: now,
        ghCreatedAt: now,
        ghUpdatedAt: now,
        isDraft: false,
        qualifying: true,
        lastSyncedAt: now,
      });
      await db.insert(schema.ossMetricsCurrent).values({
        studentId: target.id,
        totalQualifying: 1,
        open: 0,
        merged: 1,
        closedUnmerged: 0,
        reposCount: 1,
        orgsCount: 1,
        mergedExternalVerified: 1,
        lastPrAt: now,
        asOf: now,
      });

      const [verifiedProject, pendingProject, verifiedCert] = await db
        .insert(schema.workItem)
        .values([
          {
            studentId: target.id,
            campusId: campusJ.id,
            kind: "project",
            status: "pending",
            version: 1,
            title: "Verified Distributed Cache",
            submittedAt: now,
          },
          {
            studentId: target.id,
            campusId: campusJ.id,
            kind: "project",
            status: "pending",
            version: 1,
            title: "Pending Secret Project",
            submittedAt: now,
          },
          {
            studentId: target.id,
            campusId: campusJ.id,
            kind: "certificate",
            status: "verified",
            version: 1,
            title: "Verified Cloud Cert",
            verifiedAt: now,
          },
        ])
        .returning();

      await db.insert(schema.project).values([
        {
          workItemId: verifiedProject!.id,
          shortDesc: "Fast distributed KV cache",
          longDesc: "Full writeup.",
          category: "group",
          role: "Lead",
          techTags: ["Go", "Raft"],
          liveUrl: "https://cache.example.test",
          repoUrl: "https://github.com/neha-target/cache",
          team: [{ name: "Rohan", role: "Storage" }],
        },
        {
          workItemId: pendingProject!.id,
          shortDesc: "Should remain hidden",
          longDesc: "Pending work should never render.",
          category: "personal",
          role: "Author",
          techTags: ["Rust"],
          liveUrl: "https://pending.example.test",
        },
      ]);
      await db.insert(schema.certificate).values({
        workItemId: verifiedCert!.id,
        issuer: "CNCF",
        area: "Kubernetes",
        issuedOn: "2026-01-15",
        verificationUrl: "https://verify.example.test/cert-1",
      });
      await db.insert(schema.workReview).values({
        workItemId: verifiedProject!.id,
        itemVersion: 1,
        reviewerUserId: userPeer.id,
        decision: "verified",
        mentorRating: 5,
        privateNote: "CONFIDENTIAL_MENTOR_NOTE",
      });
      await db
        .update(schema.workItem)
        .set({ status: "verified", verifiedAt: now })
        .where(eq(schema.workItem.id, verifiedProject!.id));

      const peerViewer = viewerFor({
        userId: userPeer.id,
        email: peer.officialEmail,
        name: peer.fullName,
        studentId: peer.id,
        campusId: campusG.id,
        batchId: batchG.id,
        rollNo: peer.rollNo,
      });
      const peerScope = await scopeFor(peerViewer, "directory", "read", {
        db,
        studentContext: true,
      });

      const view = await getStudentMemberProfile(peerScope, slug, db);
      expect(view.isOwn).toBe(false);
      expect(view.fullName).toBe("Neha Target");
      expect(view.campusLabel).toBe("Jaipur");
      expect(view.links.map((l) => l.platform)).toEqual(
        expect.arrayContaining(["github", "linkedin", "leetcode", "codeforces", "portfolio"]),
      );
      expect(view.links.some((l) => l.platform === "resume")).toBe(false);
      expect(view.openSource.topOrganisations[0]?.login).toBe("mirai-oss-org");
      expect(view.openSource.topRepositories[0]?.fullName).toBe("mirai-oss-org/core-sdk");
      expect(view.projects.map((p) => p.title)).toEqual(["Verified Distributed Cache"]);
      expect(view.projects[0]?.team).toEqual([{ name: "Rohan", role: "Storage" }]);
      expect(view.certificates.map((c) => c.title)).toEqual(["Verified Cloud Cert"]);

      assertNoForbiddenKeys(view, [...AC_PROF_04_FORBIDDEN_KEYS, "resumeUrl"], "member profile");
      expect(JSON.stringify(view)).not.toContain("Pending Secret Project");
      expect(JSON.stringify(view)).not.toContain("CONFIDENTIAL_MENTOR_NOTE");

      // Student shares resume -> visible to members, until HQ narrows resumeUrl.
      await db
        .update(schema.studentProfile)
        .set({ shareResumeWithMembers: true })
        .where(eq(schema.studentProfile.studentId, target.id));
      const sharedView = await getStudentMemberProfile(peerScope, slug, db);
      expect(sharedView.links.find((l) => l.platform === "resume")?.url).toBe(
        "https://drive.google.com/file/d/neha-resume/view",
      );

      await setSetting(db, "privacy.fieldAudience", {
        "student_profile.skills": "super_admin",
        "student_profile.resumeUrl": "campus_admin_staff",
      });
      const narrowedView = await getStudentMemberProfile(peerScope, slug, db);
      expect(narrowedView.about.skills).toEqual([]);
      expect(narrowedView.links.some((l) => l.platform === "resume")).toBe(false);

      // Own profile via member view route: `isOwn: true` but still member-projected.
      const selfViewer = viewerFor({
        userId: userTarget.id,
        email: target.officialEmail,
        name: target.fullName,
        studentId: target.id,
        campusId: campusJ.id,
        batchId: batchJ.id,
        rollNo: target.rollNo,
      });
      const selfScope = await scopeFor(selfViewer, "directory", "read", {
        db,
        studentContext: true,
      });
      const selfMemberView = await getStudentMemberProfile(selfScope, slug, db);
      expect(selfMemberView.isOwn).toBe(true);
      assertNoForbiddenKeys(selfMemberView, AC_PROF_04_FORBIDDEN_KEYS, "own member profile");

      await setSetting(db, "privacy.fieldAudience", {
        "student.id": "super_admin",
        "student_profile.profileSlug": "super_admin",
      });
      const hiddenIdentifiers = await getStudentMemberProfile(peerScope, slug, db);
      expect(hiddenIdentifiers.studentId).toBeNull();
      expect(hiddenIdentifiers.profileSlug).toBeNull();

      // Disabling cross-campus blocks cross-campus profile view (NotFoundError).
      await setSetting(db, "directory.crossCampus", false);
      const localScope = await scopeFor(peerViewer, "directory", "read", {
        db,
        studentContext: true,
      });
      await expect(getStudentMemberProfile(localScope, slug, db)).rejects.toBeInstanceOf(
        NotFoundError,
      );

      // Inactive student is excluded (DS-4).
      await setSetting(db, "directory.crossCampus", true);
      await db
        .update(schema.student)
        .set({ status: "inactive", deactivatedAt: new Date() })
        .where(eq(schema.student.id, target.id));
      const freshCrossScope = await scopeFor(peerViewer, "directory", "read", {
        db,
        studentContext: true,
      });
      await expect(getStudentMemberProfile(freshCrossScope, slug, db)).rejects.toBeInstanceOf(
        NotFoundError,
      );

      // Anonymous scope cannot access DAL (AC-PROF-05).
      const anonScope = await scopeFor(
        {
          authenticated: false,
          userId: null,
          emailVerified: false,
          twoFactorEnabled: false,
          grants: [],
        },
        "public",
        "read",
        { db },
      );
      await expect(getStudentMemberProfile(anonScope, slug, db)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    }));
});
