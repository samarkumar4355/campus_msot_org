import { eq } from "drizzle-orm";

import { schema, type Executor } from "@campus-msot/db";
import {
  makeBatch,
  makeCampus,
  makeExternalAccount,
  makeSection,
  makeSession,
  makeStudent,
} from "@campus-msot/db/test-fixtures";

import { scopeFor } from "../src/authz";
import { seedAuthzFixtures } from "../src/authz/testing";
import { DEFAULT_SCORING_CONFIG_V1 } from "../src/scoring/config";

export async function makeAnalyticsFixture(db: Executor) {
  const auth = await seedAuthzFixtures(db);
  const actorUserId = auth.fixtures.sa.viewer.userId;
  if (!actorUserId) throw new Error("Missing DEMO HQ actor");
  const hq = await scopeFor(auth.fixtures.sa.viewer, "reports", "read", { db });
  const campus = await makeCampus(db, { name: "DEMO Comparison" });
  const empty = await makeCampus(db, { name: "DEMO Empty" });
  const batch = await makeBatch(db, campus.id, { label: "DEMO Cohort" });
  const section = await makeSection(db, batch.id);
  const session = await makeSession(db);
  await db
    .insert(schema.batchSessionYear)
    .values({ batchId: batch.id, sessionId: session.id, yearOfStudy: 2 });
  const alice = await makeStudent(db, campus.id, {
    fullName: "DEMO Private Alice",
    status: "active",
    activatedAt: new Date(),
  });
  const bob = await makeStudent(db, campus.id, { status: "active", activatedAt: new Date() });
  const invited = await makeStudent(db, campus.id);
  const inactive = await makeStudent(db, campus.id, { status: "inactive" });
  for (const person of [alice, bob, invited, inactive])
    await db.insert(schema.enrolment).values({
      studentId: person.id,
      batchId: batch.id,
      sectionId: section.id,
      isActive: true,
      startsOn: "2026-07-01",
      reason: "admission",
    });
  await db
    .update(schema.scoringConfigVersion)
    .set({ status: "retired" })
    .where(eq(schema.scoringConfigVersion.status, "active"));
  const [config] = await db
    .insert(schema.scoringConfigVersion)
    .values({ version: 900001, status: "active", config: DEFAULT_SCORING_CONFIG_V1 })
    .returning();
  if (!config) throw new Error("Missing DEMO scoring configuration");
  for (const [person, score, category, sgpa] of [
    [alice, "80", "Ready", "8"],
    [bob, "40", "Needs Work", "6"],
    [inactive, "100", "Ready", "10"],
  ] as const) {
    await db.insert(schema.readinessScoreCurrent).values({
      studentId: person.id,
      configVersionId: config.id,
      total: score,
      category,
      academics: "0",
      dsa: "0",
      projectsGithub: "0",
      openSource: "0",
      hackathons: "0",
      explanation: {},
      inputHash: "DEMO",
    });
    await db.insert(schema.semesterResult).values({
      studentId: person.id,
      sessionId: session.id,
      semesterNo: 1,
      sgpa,
      updatedBy: actorUserId,
    });
  }
  for (const [person, points] of [
    [alice, 100],
    [bob, 300],
    [inactive, 9999],
  ] as const) {
    await makeExternalAccount(db, person.id, { platform: "leetcode" });
    await db.insert(schema.codingMetricsCurrent).values({
      studentId: person.id,
      platform: "leetcode",
      problemPoints: points,
      source: "api",
      asOf: new Date("2026-11-20T06:00:00Z"),
    });
  }
  await makeExternalAccount(db, alice.id, { platform: "codeforces" });
  await db.insert(schema.codingMetricsCurrent).values({
    studentId: alice.id,
    platform: "codeforces",
    rating: 1200,
    source: "api",
    asOf: new Date("2026-11-20T06:00:00Z"),
  });
  await db.insert(schema.studentProfile).values({
    studentId: alice.id,
    githubUrl: "https://github.com/demo",
    linkedinUrl: "https://linkedin.com/in/demo",
    resumeUrl: "https://example.test/resume",
  });
  const github = await makeExternalAccount(db, alice.id, { platform: "github" });
  const [owner] = await db
    .insert(schema.ghOwner)
    .values({
      githubId: campus.id,
      login: "DEMO Organisation",
      type: "Organization",
      htmlUrl: "https://github.com/demo",
    })
    .returning();
  if (!owner) throw new Error("Missing DEMO owner");
  const [repo] = await db
    .insert(schema.ghRepository)
    .values({
      githubId: batch.id,
      ownerId: owner.id,
      fullName: "demo/repo",
      isFork: false,
      htmlUrl: "https://github.com/demo/repo",
    })
    .returning();
  if (!repo) throw new Error("Missing DEMO repository");
  for (const [i, state, merged] of [
    [1, "open", false],
    [2, "closed", true],
    [3, "closed", false],
  ] as const)
    await db.insert(schema.ghPullRequest).values({
      githubId: `${campus.id}-${i}`,
      nodeId: `${campus.id}-${i}`,
      repositoryId: repo.id,
      externalAccountId: github.id,
      studentId: alice.id,
      authorGithubId: "demo",
      authorLogin: "demo",
      number: i,
      title: "DEMO PR",
      htmlUrl: `https://github.com/demo/repo/pull/${i}`,
      state,
      mergedAt: merged ? new Date("2026-11-21T00:00:00Z") : null,
      closedAt: state === "closed" ? new Date("2026-11-21T00:00:00Z") : null,
      ghCreatedAt: new Date("2026-11-20T06:00:00Z"),
      ghUpdatedAt: new Date(),
      lastSyncedAt: new Date(),
      isDraft: false,
      qualifying: true,
    });
  for (const [kind, status] of [
    ["project", "verified"],
    ["project", "pending"],
    ["hackathon", "verified"],
  ] as const) {
    const [work] = await db
      .insert(schema.workItem)
      .values({
        studentId: alice.id,
        campusId: campus.id,
        title: "DEMO Work",
        kind,
        status,
        submittedAt: new Date("2026-11-20T06:00:00Z"),
      })
      .returning();
    if (!work) throw new Error("Missing DEMO work");
    if (kind === "hackathon")
      await db.insert(schema.hackathonEntry).values({
        workItemId: work.id,
        eventName: "DEMO Hackathon",
        organiser: "DEMO",
        level: "national",
        result: "winner",
        eventDate: "2026-11-20",
        proofUrl: "https://example.test/proof",
      });
  }
  await db.transaction(async (tx) => {
    const [o] = await tx
      .insert(schema.opportunity)
      .values({
        ownerScope: "campus",
        ownerCampusId: campus.id,
        category: "hackathon",
        title: "DEMO Opportunity",
        organiser: "DEMO",
        descriptionMd: "DEMO",
        applyUrl: "https://example.test/apply",
        deadlineTz: "Asia/Kolkata",
        deadlineAt: new Date(Date.now() + 86400000),
        publishStatus: "published",
        createdBy: actorUserId,
        updatedBy: actorUserId,
      })
      .returning();
    if (!o) throw new Error("Missing DEMO opportunity");
    await tx
      .insert(schema.opportunityTargetCampus)
      .values({ opportunityId: o.id, campusId: campus.id });
  });
  const [snapshot] = await db
    .insert(schema.readinessSnapshot)
    .values({
      label: "2098-Q1",
      status: "running",
      takenAt: new Date("2026-11-20T06:00:00Z"),
      takenBy: actorUserId,
      configVersionId: config.id,
    })
    .returning();
  if (!snapshot) throw new Error("Missing DEMO snapshot");
  await db.insert(schema.readinessSnapshotRow).values({
    snapshotId: snapshot.id,
    studentId: inactive.id,
    campusId: campus.id,
    batchId: batch.id,
    sectionId: section.id,
    configVersionId: config.id,
    total: "75",
    category: "Almost",
    academics: "0",
    dsa: "0",
    projectsGithub: "0",
    openSource: "0",
    hackathons: "0",
  });
  await db
    .update(schema.readinessSnapshot)
    .set({ status: "complete" })
    .where(eq(schema.readinessSnapshot.id, snapshot.id));
  return { auth, hq, campus, empty, batch, section, session, alice, bob, config, snapshot };
}
