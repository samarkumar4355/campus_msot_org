import { randomBytes, randomUUID } from "node:crypto";

import { eq, inArray } from "drizzle-orm";

import { hashOneTimeToken, issueStaffInviteToken } from "@campus-msot/core/auth";
import { schema } from "@campus-msot/db";

import { openOwnerDb, provisionUser, removeUser, type ProvisionedUser } from "./hq";
import { clearStudentPlatformData } from "./platform-cleanup";

export type QaRole = "member" | "staff" | "president" | "hq" | "onboarding" | "setup" | "invite";

export async function hardeningFixture() {
  const { db, pool, env } = openOwnerDb();
  const tag = randomUUID().slice(0, 8);
  const users = {} as Record<QaRole, ProvisionedUser>;
  const students: string[] = [];
  const [campus] = await db.select().from(schema.campus).where(eq(schema.campus.slug, "ghaziabad"));
  if (!campus) throw new Error("Missing DEMO campus.");
  const [batch] = await db
    .select()
    .from(schema.batch)
    .where(eq(schema.batch.campusId, campus.id))
    .limit(1);
  if (!batch) throw new Error("Missing DEMO cohort.");
  let studentId = "",
    presidentStudentId = "",
    profileSlug = "";
  const handle = `demo-qa-${tag}`;
  for (const role of [
    "member",
    "staff",
    "president",
    "hq",
    "onboarding",
    "setup",
    "invite",
  ] as const) {
    const user = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
      email: `demo.qa.${role}.${tag}@students.mirai.test`,
      name: `DEMO QA ${role}`,
    });
    users[role] = user;
    if (["staff", "president", "invite"].includes(role))
      await db.insert(schema.roleAssignment).values({
        userId: user.userId,
        role: "campus_admin",
        campusId: campus.id,
        title: role === "president" ? "president" : "campus_manager",
      });
    if (["hq", "setup"].includes(role))
      await db.insert(schema.roleAssignment).values({ userId: user.userId, role: "super_admin" });
    if (["member", "president", "onboarding"].includes(role)) {
      const [student] = await db
        .insert(schema.student)
        .values({
          userId: user.userId,
          campusId: campus.id,
          rollNo: role === "member" ? `DEMO-000-QA-${tag}` : `DEMO-QA-${role}-${tag}`,
          fullName: `DEMO QA ${role} ${tag}`,
          officialEmail: user.email,
          status: "active",
          activatedAt: new Date(),
        })
        .returning();
      if (!student) throw new Error("Missing DEMO student.");
      students.push(student.id);
      if (role === "president") presidentStudentId = student.id;
      await db.insert(schema.enrolment).values({
        studentId: student.id,
        batchId: batch.id,
        startsOn: "2026-07-01",
        isActive: true,
        reason: "admission",
      });
      const [profile] = await db
        .insert(schema.studentProfile)
        .values({
          studentId: student.id,
          bio: "DEMO accessibility fixture",
          skills: ["TypeScript"],
          githubUrl: `https://github.com/${handle}${role === "member" ? "" : `-${role}`}`,
          linkedinUrl: `https://linkedin.com/in/${handle}-${role}`,
          resumeUrl: `https://drive.google.com/file/d/DEMO-${tag}/view`,
          profileCompletedAt: role === "onboarding" ? null : new Date(),
        })
        .returning();
      await db.insert(schema.externalAccount).values({
        studentId: student.id,
        platform: "leetcode",
        handle: `${handle}-${role}`,
        handleNormalized: `${handle}-${role}`,
        profileUrl: `https://leetcode.com/u/${handle}-${role}/`,
      });
      if (role !== "member")
        await db.insert(schema.externalAccount).values({
          studentId: student.id,
          platform: "github",
          handle: `${handle}-${role}`,
          handleNormalized: `${handle}-${role}`,
          profileUrl: `https://github.com/${handle}-${role}`,
        });
      if (role === "member") {
        studentId = student.id;
        profileSlug = profile!.profileSlug;
        await db.insert(schema.externalAccount).values({
          studentId,
          platform: "github",
          handle,
          handleNormalized: handle,
          platformUserId: `990${Date.now()}`,
          profileUrl: `https://github.com/${handle}`,
          ownershipVerifiedAt: new Date(),
        });
      }
    }
  }
  await db
    .update(schema.user)
    .set({ status: "disabled" })
    .where(eq(schema.user.id, users.invite.userId));
  const invite = await issueStaffInviteToken(db, users.invite.userId);
  const setToken = randomBytes(32).toString("base64url");
  await db.insert(schema.activationToken).values({
    purpose: "set_password",
    userId: users.setup.userId,
    tokenHash: hashOneTimeToken(setToken),
    expiresAt: new Date(Date.now() + 3600_000),
  });
  const activation = randomBytes(32).toString("base64url");
  const [roster] = await db
    .insert(schema.student)
    .values({
      campusId: campus.id,
      rollNo: `DEMO-QA-ACT-${tag}`,
      fullName: "DEMO activation QA",
      officialEmail: `demo.qa.activate.${tag}@students.mirai.test`,
      status: "invited",
    })
    .returning();
  if (!roster) throw new Error("Missing activation roster.");
  students.push(roster.id);
  await db.insert(schema.activationToken).values({
    purpose: "student_activation",
    studentId: roster.id,
    tokenHash: hashOneTimeToken(activation),
    expiresAt: new Date(Date.now() + 3600_000),
  });
  const [work] = await db
    .insert(schema.workItem)
    .values({
      studentId,
      campusId: campus.id,
      kind: "project",
      title: "DEMO QA keyboard project",
      status: "pending",
      submittedAt: new Date(),
    })
    .returning();
  if (!work) throw new Error("Missing work fixture.");
  await db.insert(schema.project).values({
    workItemId: work.id,
    shortDesc: "DEMO project",
    role: "Developer",
    liveUrl: "https://projects.example.test",
    longDesc: "DEMO keyboard and accessibility fixture",
    category: "personal",
    techTags: ["TypeScript"],
  });
  const [presidentWork] = await db
    .insert(schema.workItem)
    .values({
      studentId: presidentStudentId,
      campusId: campus.id,
      kind: "project",
      title: "DEMO QA president project",
      status: "draft",
    })
    .returning();
  if (!presidentWork) throw new Error("Missing president's own-work fixture.");
  await db.insert(schema.project).values({
    workItemId: presidentWork.id,
    shortDesc: "DEMO project",
    longDesc: "DEMO president-owned draft",
    category: "personal",
    role: "Developer",
    liveUrl: "https://projects.example.test",
    techTags: ["TypeScript"],
  });
  const [club] = await db
    .insert(schema.club)
    .values({
      campusId: campus.id,
      slug: handle,
      name: "DEMO QA club",
      category: "technical",
      description: "DEMO club description",
      createdBy: users.hq.userId,
      updatedBy: users.hq.userId,
    })
    .returning();
  const [event] = await db
    .insert(schema.event)
    .values({
      campusId: campus.id,
      slug: handle,
      title: "DEMO QA event",
      category: "workshop",
      descriptionMd: "DEMO event description",
      registrationUrl: "https://events.example.test",
      startsAt: new Date("2027-06-01T10:00:00Z"),
      endsAt: new Date("2027-06-01T11:00:00Z"),
      visibility: "public",
      createdBy: users.hq.userId,
      updatedBy: users.hq.userId,
    })
    .returning();
  const opportunity = await db.transaction(async (tx) => {
    const [opportunity] = await tx
      .insert(schema.opportunity)
      .values({
        category: "hackathon",
        title: "DEMO QA opportunity",
        organiser: "DEMO organiser",
        descriptionMd: "DEMO opportunity description",
        applyUrl: "https://opportunities.example.test",
        deadlineTz: "Asia/Kolkata",
        ownerScope: "campus",
        ownerCampusId: campus.id,
        targetsAll: false,
        publishStatus: "published",
        createdBy: users.hq.userId,
        updatedBy: users.hq.userId,
      })
      .returning();
    if (!opportunity) throw new Error("Missing opportunity fixture.");
    await tx
      .insert(schema.opportunityTargetCampus)
      .values({ opportunityId: opportunity.id, campusId: campus.id });
    return opportunity;
  });
  const jobs = await db
    .insert(schema.importJob)
    .values(
      (["hq", "staff", "president"] as const).map((role) => ({
        kind: "students" as const,
        campusId: campus.id,
        createdBy: users[role].userId,
        fileName: "DEMO-qa.csv",
        summary: { headers: ["roll_no", "full_name", "official_email", "batch"] },
        fileSha256: "0".repeat(64),
        expiresAt: new Date(Date.now() + 86400_000),
        retainUntil: new Date(Date.now() + 30 * 86400_000),
      })),
    )
    .returning();
  const job = jobs[0];
  if (!club || !event || !opportunity || !job || jobs.length !== 3)
    throw new Error("Missing dynamic page fixtures.");
  return {
    db,
    pool,
    users,
    studentId,
    profileSlug,
    handle,
    workId: work.id,
    presidentWorkId: presidentWork.id,
    clubId: club.id,
    eventId: event.id,
    eventSlug: event.slug,
    opportunityId: opportunity.id,
    jobIds: { hq: jobs[0]!.id, staff: jobs[1]!.id, president: jobs[2]!.id },
    activation,
    setToken,
    inviteToken: invite.rawToken,
    async cleanup(): Promise<void> {
      await db.delete(schema.importJob).where(
        inArray(
          schema.importJob.id,
          jobs.map((row) => row.id),
        ),
      );
      await db.delete(schema.event).where(eq(schema.event.id, event.id));
      await db.delete(schema.club).where(eq(schema.club.id, club.id));
      await db.transaction(async (tx) => {
        await tx
          .delete(schema.opportunityTargetCampus)
          .where(eq(schema.opportunityTargetCampus.opportunityId, opportunity.id));
        await tx.delete(schema.opportunity).where(eq(schema.opportunity.id, opportunity.id));
      });
      await db
        .delete(schema.project)
        .where(inArray(schema.project.workItemId, [work.id, presidentWork.id]));
      await db
        .delete(schema.workItem)
        .where(inArray(schema.workItem.id, [work.id, presidentWork.id]));
      await db
        .delete(schema.activationToken)
        .where(inArray(schema.activationToken.studentId, students));
      for (const id of students) await clearStudentPlatformData(db, id);
      await db.transaction(async (tx) => {
        // Block new worker-derived rows until these fixture students have been removed.
        await tx
          .select({ id: schema.student.id })
          .from(schema.student)
          .where(inArray(schema.student.id, students))
          .for("update");
        await tx
          .delete(schema.readinessScoreCurrent)
          .where(inArray(schema.readinessScoreCurrent.studentId, students));
        await tx
          .delete(schema.readinessSnapshotRow)
          .where(inArray(schema.readinessSnapshotRow.studentId, students));
        await tx
          .delete(schema.studentProfile)
          .where(inArray(schema.studentProfile.studentId, students));
        await tx.delete(schema.enrolment).where(inArray(schema.enrolment.studentId, students));
        await tx.delete(schema.student).where(inArray(schema.student.id, students));
      });
      for (const user of Object.values(users)) await removeUser(db, user.userId);
      await pool.end();
    },
  };
}
export type HardeningFixture = Awaited<ReturnType<typeof hardeningFixture>>;
