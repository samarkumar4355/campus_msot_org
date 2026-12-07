import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { eq, inArray } from "drizzle-orm";

import { schema } from "@campus-msot/db";

import {
  openOwnerDb,
  provisionUser,
  removeUser,
  seriousAxeViolations,
  signIn,
  signInSuperAdmin,
} from "./support/hq";
import { clearStudentPlatformData } from "./support/platform-cleanup";

test("AC-PROF-04/05 student profile: directory modal, leaderboard modals, direct URL, keyboard focus & private field hiding", async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(210_000);
  page.setDefaultTimeout(15_000);
  const { db, pool, env } = openOwnerDb();
  const tag = randomUUID().slice(0, 8);
  const hiddenSkill = `UniqueSkill${randomUUID().replaceAll("-", "").slice(0, 8)}`;

  const [campus] = await db.select().from(schema.campus).where(eq(schema.campus.slug, "ghaziabad"));
  if (!campus) throw new Error("Expected seeded Ghaziabad campus.");
  const [batch] = await db
    .select()
    .from(schema.batch)
    .where(eq(schema.batch.campusId, campus.id))
    .limit(1);
  if (!batch) throw new Error("Expected seeded batch.");

  const viewer = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `demo.prof.v.${tag}@students.mirai.test`,
    name: `Aarav Prof ${tag}`,
  });
  const peer = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `demo.prof.p.${tag}@students.mirai.test`,
    name: `Neha Prof ${tag}`,
  });

  const studentIds: string[] = [];
  let ghOwnerId: string | undefined;
  let ghRepoId: string | undefined;
  let hqUserId: string | undefined;
  const priorPrivacy = await db
    .select()
    .from(schema.systemSetting)
    .where(eq(schema.systemSetting.key, "privacy.fieldAudience"));
  const contexts: Array<Awaited<ReturnType<typeof browser.newContext>>> = [];

  try {
    await db
      .insert(schema.systemSetting)
      .values({ key: "privacy.fieldAudience", value: {} })
      .onConflictDoUpdate({ target: schema.systemSetting.key, set: { value: {} } });
    const [viewerRow] = await db
      .insert(schema.student)
      .values({
        userId: viewer.userId,
        campusId: campus.id,
        fullName: `Aarav Prof ${tag}`,
        officialEmail: viewer.email,
        rollNo: `DEMO-PROFV-${tag}`,
        phone: "+919222222201",
        status: "active",
        activatedAt: new Date(),
      })
      .returning();
    const [peerRow] = await db
      .insert(schema.student)
      .values({
        userId: peer.userId,
        campusId: campus.id,
        fullName: `Neha Prof ${tag}`,
        officialEmail: peer.email,
        rollNo: `DEMO-PROFP-${tag}`,
        phone: "+919222222202",
        status: "active",
        activatedAt: new Date(),
      })
      .returning();
    if (!viewerRow || !peerRow) throw new Error("Failed to insert test students.");
    studentIds.push(viewerRow.id, peerRow.id);

    await db.insert(schema.enrolment).values([
      {
        studentId: viewerRow.id,
        batchId: batch.id,
        startsOn: "2025-08-01",
        isActive: true,
        reason: "admission",
      },
      {
        studentId: peerRow.id,
        batchId: batch.id,
        startsOn: "2025-08-01",
        isActive: true,
        reason: "admission",
      },
    ]);

    const viewerHandle = `aarav-gh-${tag}`;
    const peerHandle = `neha-gh-${tag}`;
    await db.insert(schema.studentProfile).values([
      {
        studentId: viewerRow.id,
        bio: "Systems & compilers student.",
        track: "Systems",
        skills: ["TypeScript", "SQL"],
        githubUrl: `https://github.com/${viewerHandle}`,
        linkedinUrl: `https://www.linkedin.com/in/${viewerHandle}`,
        resumeUrl: `https://drive.google.com/file/d/viewer-${tag}/view`,
        shareResumeWithMembers: false,
        profileCompletedAt: new Date(),
      },
      {
        studentId: peerRow.id,
        bio: `Peer bio ${tag}`,
        track: "Full-Stack",
        skills: [hiddenSkill, "PostgreSQL"],
        interests: ["Distributed Systems"],
        githubUrl: `https://github.com/${peerHandle}`,
        linkedinUrl: `https://www.linkedin.com/in/${peerHandle}`,
        portfolioUrl: `https://neha-${tag}.example.test`,
        resumeUrl: `https://drive.google.com/file/d/peer-${tag}/view`,
        shareResumeWithMembers: false,
        profileCompletedAt: new Date(),
      },
    ]);

    const [viewerProfile] = await db
      .select({ slug: schema.studentProfile.profileSlug })
      .from(schema.studentProfile)
      .where(eq(schema.studentProfile.studentId, viewerRow.id));
    const [peerProfile] = await db
      .select({ slug: schema.studentProfile.profileSlug })
      .from(schema.studentProfile)
      .where(eq(schema.studentProfile.studentId, peerRow.id));
    if (!viewerProfile?.slug || !peerProfile?.slug) throw new Error("Expected slugs");

    const now = new Date();
    const [viewerGh] = await db
      .insert(schema.externalAccount)
      .values([
        {
          studentId: viewerRow.id,
          platform: "github",
          handle: viewerHandle,
          handleNormalized: viewerHandle,
          profileUrl: `https://github.com/${viewerHandle}`,
          platformUserId: `gh-v-${tag}`,
          ownershipVerifiedAt: now,
        },
        {
          studentId: viewerRow.id,
          platform: "leetcode",
          handle: `aarav-lc-${tag}`,
          handleNormalized: `aarav-lc-${tag}`,
          profileUrl: `https://leetcode.com/u/aarav-lc-${tag}/`,
        },
      ])
      .returning();

    const peerAccounts = await db
      .insert(schema.externalAccount)
      .values([
        {
          studentId: peerRow.id,
          platform: "github",
          handle: peerHandle,
          handleNormalized: peerHandle,
          profileUrl: `https://github.com/${peerHandle}`,
          platformUserId: `gh-p-${tag}`,
          ownershipVerifiedAt: now,
        },
        {
          studentId: peerRow.id,
          platform: "leetcode",
          handle: `neha-lc-${tag}`,
          handleNormalized: `neha-lc-${tag}`,
          profileUrl: `https://leetcode.com/u/neha-lc-${tag}/`,
        },
        {
          studentId: peerRow.id,
          platform: "codeforces",
          handle: `neha-cf-${tag}`,
          handleNormalized: `neha-cf-${tag}`,
          profileUrl: `https://codeforces.com/profile/neha-cf-${tag}`,
        },
      ])
      .returning();

    const peerGh = peerAccounts.find((a) => a.platform === "github")!;
    const peerLc = peerAccounts.find((a) => a.platform === "leetcode")!;
    await db.insert(schema.platformSyncState).values([
      { externalAccountId: viewerGh!.id, status: "ok", lastSuccessAt: now },
      { externalAccountId: peerGh.id, status: "ok", lastSuccessAt: now },
      { externalAccountId: peerLc.id, status: "ok", lastSuccessAt: now },
    ]);
    await db.insert(schema.codingMetricsCurrent).values({
      studentId: peerRow.id,
      platform: "leetcode",
      rating: 4100,
      solvedTotal: 320,
      solvedEasy: 120,
      solvedMedium: 140,
      solvedHard: 60,
      problemPoints: 999999,
      source: "api",
      asOf: now,
    });

    const [owner] = await db
      .insert(schema.ghOwner)
      .values({
        githubId: `91${tag}`,
        login: `oss-org-${tag}`,
        type: "Organization",
        htmlUrl: `https://github.com/oss-org-${tag}`,
      })
      .returning();
    ghOwnerId = owner!.id;
    const [repo] = await db
      .insert(schema.ghRepository)
      .values({
        githubId: `92${tag}`,
        ownerId: owner!.id,
        fullName: `oss-org-${tag}/sdk`,
        isFork: false,
        isPrivate: false,
        htmlUrl: `https://github.com/oss-org-${tag}/sdk`,
      })
      .returning();
    ghRepoId = repo!.id;
    await db.insert(schema.ghPullRequest).values({
      githubId: `93${tag}`,
      nodeId: `PR_${tag}`,
      repositoryId: repo!.id,
      externalAccountId: peerGh.id,
      studentId: peerRow.id,
      authorGithubId: `gh-p-${tag}`,
      authorLogin: peerHandle,
      authorIsBot: false,
      number: 7,
      title: "Fix query planner",
      htmlUrl: `https://github.com/oss-org-${tag}/sdk/pull/7`,
      state: "closed",
      mergedAt: now,
      ghCreatedAt: now,
      ghUpdatedAt: now,
      isDraft: false,
      qualifying: true,
      lastSyncedAt: now,
    });
    await db.insert(schema.ossMetricsCurrent).values({
      studentId: peerRow.id,
      totalQualifying: 5000,
      open: 1,
      merged: 4998,
      closedUnmerged: 1,
      reposCount: 1,
      orgsCount: 1,
      mergedExternalVerified: 4998,
      lastPrAt: now,
      asOf: now,
    });

    // Academic & verified + pending work + review privateNote on peer.
    const [sgpaSession] = await db.select().from(schema.academicSession).limit(1);
    if (!sgpaSession) throw new Error("Missing DEMO academic session");
    await db.insert(schema.semesterResult).values({
      sessionId: sgpaSession.id,
      studentId: peerRow.id,
      semesterNo: 1,
      sgpa: "9.88",
      updatedBy: viewer.userId,
    });

    const [verProj, penProj, verAch, verHack, verCert] = await db
      .insert(schema.workItem)
      .values([
        {
          studentId: peerRow.id,
          campusId: campus.id,
          kind: "project",
          status: "pending",
          version: 1,
          title: `Verified Engine ${tag}`,
          submittedAt: now,
        },
        {
          studentId: peerRow.id,
          campusId: campus.id,
          kind: "project",
          status: "pending",
          version: 1,
          title: `Secret Pending ${tag}`,
          submittedAt: now,
        },
        {
          studentId: peerRow.id,
          campusId: campus.id,
          kind: "achievement",
          status: "verified",
          version: 1,
          title: `ICPC Regionals ${tag}`,
          verifiedAt: now,
        },
        {
          studentId: peerRow.id,
          campusId: campus.id,
          kind: "hackathon",
          status: "verified",
          version: 1,
          title: `HackMirai ${tag}`,
          verifiedAt: now,
        },
        {
          studentId: peerRow.id,
          campusId: campus.id,
          kind: "certificate",
          status: "verified",
          version: 1,
          title: `AWS Solutions ${tag}`,
          verifiedAt: now,
        },
      ])
      .returning();

    await db.insert(schema.project).values([
      {
        workItemId: verProj!.id,
        shortDesc: "Real-time telemetry engine",
        longDesc: "Full writeup.",
        category: "group",
        role: "Lead",
        techTags: ["Rust", "ClickHouse"],
        liveUrl: "https://engine.example.test",
        repoUrl: "https://github.com/example/engine",
        team: [{ name: "Kabir", role: "Frontend" }],
      },
      {
        workItemId: penProj!.id,
        shortDesc: "Hidden pending project",
        longDesc: "Must not render.",
        category: "personal",
        role: "Owner",
        techTags: ["Go"],
        liveUrl: "https://hidden.example.test",
      },
    ]);
    await db.insert(schema.achievement).values({
      workItemId: verAch!.id,
      description: "Top 10 finalist",
      issuer: "ICPC",
      eventName: "Asia West",
      achievedOn: "2026-02-01",
      resultRank: "Finalist",
      category: "competitive_programming",
      proofUrl: "https://icpc.example.test/proof",
    });
    await db.insert(schema.hackathonEntry).values({
      workItemId: verHack!.id,
      eventName: "HackMirai 2026",
      organiser: "Mirai",
      level: "national",
      result: "winner",
      eventDate: "2026-03-01",
      proofUrl: "https://hackmirai.example.test/win",
    });
    await db.insert(schema.certificate).values({
      workItemId: verCert!.id,
      issuer: "AWS",
      area: "Cloud",
      issuedOn: "2026-04-01",
      verificationUrl: "https://aws.example.test/verify",
    });
    await db.insert(schema.workReview).values({
      workItemId: verProj!.id,
      itemVersion: 1,
      reviewerUserId: viewer.userId,
      decision: "verified",
      mentorRating: 5,
      privateNote: `TOP_SECRET_NOTE_${tag}`,
    });
    await db
      .update(schema.workItem)
      .set({ status: "verified", verifiedAt: now })
      .where(eq(schema.workItem.id, verProj!.id));

    // AC-PROF-05: anonymous visitor redirects to login with zero profile payload.
    const anonCtx = await browser.newContext();
    const anonPage = await anonCtx.newPage();
    try {
      anonPage.setDefaultTimeout(15_000);
      await anonPage.goto(`/app/students/${peerProfile.slug}`);
      await expect(anonPage).toHaveURL(/\/login\?next=/);
      await expect(anonPage.locator("body")).not.toContainText(`Neha Prof ${tag}`);
    } finally {
      await anonCtx.close();
    }

    // Sign in as viewer.
    await signIn(page, viewer);
    await expect(page).toHaveURL(/\/app$/);

    // 1. Open from Directory -> intercepting modal.
    await page.goto("/app/students");
    await page.getByLabel("Search students").fill(`Neha Prof ${tag}`);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page).toHaveURL(/\/app\/students\?q=/);
    const dirLink = page.getByRole("link", { name: `Neha Prof ${tag}` }).first();
    await dirLink.focus();
    await dirLink.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/app/students/${peerProfile.slug}$`));

    const modal = page.getByRole("dialog");
    await expect(modal).toHaveAccessibleName(`Neha Prof ${tag}`);
    await expect(modal).toContainText(`Peer bio ${tag}`);
    await expect(modal).toContainText(`oss-org-${tag}`);
    await expect(modal).toContainText(`Verified Engine ${tag}`);
    await expect(modal).toContainText("Team: Kabir (Frontend)");
    await expect(modal).toContainText(`ICPC Regionals ${tag}`);
    await expect(modal).toContainText(`HackMirai ${tag}`);
    await expect(modal).toContainText(`AWS Solutions ${tag}`);
    // Resume not shared, pending project, private email/roll/phone/academics/review note never appear.
    await expect(modal.getByRole("link", { name: /Resume/ })).toHaveCount(0);
    await expect(modal).not.toContainText(`Secret Pending ${tag}`);
    await expect(modal).not.toContainText(`DEMO-PROFP-${tag}`);
    await expect(modal).not.toContainText(peer.email);
    await expect(modal).not.toContainText("+919222222202");
    await expect(modal).not.toContainText("9.88");
    await expect(modal).not.toContainText(`TOP_SECRET_NOTE_${tag}`);
    const githubLink = modal.getByRole("link", { name: /^GitHub \(github\.com\)/ }).first();
    await expect(githubLink).toHaveAttribute("rel", /noopener noreferrer/);
    await page.context().route(`https://github.com/${peerHandle}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: "DEMO external link destination",
      });
    });
    const [githubTab] = await Promise.all([page.waitForEvent("popup"), githubLink.click()]);
    await expect(githubTab).toHaveURL(`https://github.com/${peerHandle}`);
    await githubTab.close();
    for (const hiddenValue of [
      peer.email,
      `DEMO-PROFP-${tag}`,
      "+919222222202",
      `TOP_SECRET_NOTE_${tag}`,
      `Secret Pending ${tag}`,
    ]) {
      expect(await page.content()).not.toContain(hiddenValue);
    }

    // Keyboard focus inside modal, Tab stays trapped inside, Escape closes modal cleanly and returns URL & focus.
    const focusedInsideModal = await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]');
      return Boolean(dialog && document.activeElement && dialog.contains(document.activeElement));
    });
    expect(focusedInsideModal).toBe(true);
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press("Tab");
      expect(await modal.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    }
    expect(await seriousAxeViolations(page)).toEqual([]);
    await modal.getByRole("button", { name: "Close" }).focus();
    await page.keyboard.press("Escape");
    await expect(modal).toBeHidden();
    await expect(page).toHaveURL(/\/app\/students\?q=/);
    await expect(dirLink).toBeFocused();
    await page.goForward();
    await expect(page.getByRole("dialog")).toHaveAccessibleName(`Neha Prof ${tag}`);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();

    // 2. Open from Programming leaderboard -> intercepting modal.
    await page.goto("/app/programming/leetcode");
    const progLink = page.getByRole("link", { name: `Neha Prof ${tag}` }).first();
    await progLink.scrollIntoViewIfNeeded();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
    await progLink.focus();
    await progLink.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/app/students/${peerProfile.slug}$`));
    await expect(page.getByRole("dialog")).toHaveAccessibleName(`Neha Prof ${tag}`);
    const closeControl = page.getByRole("dialog").getByRole("button", { name: "Close" });
    const bounds = await closeControl.boundingBox();
    if (!bounds) throw new Error("Expected visible modal close control.");
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize()?.width ?? 1280);
    await closeControl.click();
    await expect(page.getByRole("dialog")).toBeHidden();

    // 3. Open from Open Source leaderboard -> intercepting modal.
    await page.goto("/app/open-source");
    const ossLink = page.getByRole("link", { name: `Neha Prof ${tag}` }).first();
    await ossLink.scrollIntoViewIfNeeded();
    await ossLink.click();
    await expect(page).toHaveURL(new RegExp(`/app/students/${peerProfile.slug}$`));
    await expect(page.getByRole("dialog")).toHaveAccessibleName(`Neha Prof ${tag}`);

    // 4. Open by direct URL -> full page (no dialog).
    await page.goto(`/app/students/${peerProfile.slug}`);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1, name: `Neha Prof ${tag}` })).toBeVisible();
    await expect(page.getByText(`Verified Engine ${tag}`)).toBeVisible();
    await expect(page.locator("body")).not.toContainText(`Secret Pending ${tag}`);
    expect(await seriousAxeViolations(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(
      false,
    );

    // 5. Own profile through `/app/students/[ownSlug]` shows members view + Edit Profile hint.
    await page.goto(`/app/students/${viewerProfile.slug}`);
    await expect(page.getByTestId("own-profile-members-hint")).toBeVisible();
    await expect(page.getByRole("link", { name: "Edit Profile" }).last()).toHaveAttribute(
      "href",
      "/app/me/profile",
    );
    await expect(page.getByRole("link", { name: "View Open Source details" })).toHaveAttribute(
      "href",
      `/app/open-source/${viewerHandle}`,
    );
    await expect(page.getByTestId("student-member-profile")).not.toContainText(`DEMO-PROFV-${tag}`);
    await expect(page.getByTestId("student-member-profile")).not.toContainText(viewer.email);

    const hqCtx = await browser.newContext({ baseURL: new URL(page.url()).origin });
    contexts.push(hqCtx);
    const hqPage = await hqCtx.newPage();
    const hq = await signInSuperAdmin(hqPage, db, env.BETTER_AUTH_SECRET!, `privacy-${tag}`);
    hqUserId = hq.userId;
    await hqPage.goto("/hq/settings/privacy");
    await hqPage.getByLabel("Audience for student_profile.skills").selectOption("super_admin");
    await hqPage.getByRole("button", { name: "Save field privacy" }).click();
    await expect(hqPage.getByText("Field privacy settings saved.")).toBeVisible();
    await page.goto(`/app/students/${peerProfile.slug}`);
    expect(await page.content()).not.toContain(hiddenSkill);
    await page.goto(`/app/students?q=${encodeURIComponent(hiddenSkill)}`);
    await expect(
      page.getByRole("heading", { name: "No students match these filters" }),
    ).toBeVisible();

    const phoneAudience = hqPage.getByLabel("Audience for student.phone");
    await phoneAudience.evaluate((element) => {
      const option = document.createElement("option");
      option.value = "members";
      option.textContent = "Invalid widening attempt";
      element.append(option);
    });
    await phoneAudience.selectOption("members");
    await hqPage.getByRole("button", { name: "Save field privacy" }).click();
    await expect(hqPage.getByText(/student.phone cannot be widened past/).first()).toBeVisible();

    const peerCtx = await browser.newContext({ baseURL: new URL(page.url()).origin });
    contexts.push(peerCtx);
    const peerPage = await peerCtx.newPage();
    await signIn(peerPage, peer);
    await expect(peerPage).toHaveURL(/\/app$/);
    await peerPage.goto("/app/me/profile");
    await expect(peerPage.getByLabel("Skills", { exact: true })).toHaveValue(
      `${hiddenSkill}, PostgreSQL`,
    );
    await peerPage.getByLabel("Share my resume link with other students").check();
    await peerPage.getByRole("button", { name: "Save profile", exact: true }).click();
    await expect(peerPage.getByText("Profile saved.", { exact: true })).toBeVisible();
    await page.goto(`/app/students/${peerProfile.slug}`);
    await expect(
      page.getByRole("link", { name: /^Resume \(drive\.google\.com\)/ }),
    ).toHaveAttribute("href", `https://drive.google.com/file/d/peer-${tag}/view`);
    expect(await page.content()).not.toContain(hiddenSkill);
    await page.screenshot({ path: testInfo.outputPath("student-profile.png"), fullPage: true });
  } finally {
    for (const ctx of contexts) await ctx.close();
    await db
      .delete(schema.systemSetting)
      .where(eq(schema.systemSetting.key, "privacy.fieldAudience"));
    if (priorPrivacy.length > 0) await db.insert(schema.systemSetting).values(priorPrivacy);
    if (studentIds.length > 0) {
      const items = await db
        .select({ id: schema.workItem.id })
        .from(schema.workItem)
        .where(inArray(schema.workItem.studentId, studentIds));
      const itemIds = items.map((i) => i.id);
      if (itemIds.length > 0) {
        await db.delete(schema.workReview).where(inArray(schema.workReview.workItemId, itemIds));
        await db.delete(schema.project).where(inArray(schema.project.workItemId, itemIds));
        await db.delete(schema.achievement).where(inArray(schema.achievement.workItemId, itemIds));
        await db
          .delete(schema.hackathonEntry)
          .where(inArray(schema.hackathonEntry.workItemId, itemIds));
        await db.delete(schema.certificate).where(inArray(schema.certificate.workItemId, itemIds));
        await db.delete(schema.workItem).where(inArray(schema.workItem.id, itemIds));
      }
      await db
        .delete(schema.semesterResult)
        .where(inArray(schema.semesterResult.studentId, studentIds));
    }
    for (const id of studentIds) {
      await clearStudentPlatformData(db, id);
      await db
        .delete(schema.readinessScoreCurrent)
        .where(eq(schema.readinessScoreCurrent.studentId, id));
      await db
        .delete(schema.fieldVisibilityOverride)
        .where(eq(schema.fieldVisibilityOverride.studentId, id));
      await db.delete(schema.enrolment).where(eq(schema.enrolment.studentId, id));
      await db.delete(schema.studentProfile).where(eq(schema.studentProfile.studentId, id));
      await db.delete(schema.student).where(eq(schema.student.id, id));
    }
    if (ghRepoId) await db.delete(schema.ghRepository).where(eq(schema.ghRepository.id, ghRepoId));
    if (ghOwnerId) await db.delete(schema.ghOwner).where(eq(schema.ghOwner.id, ghOwnerId));
    await removeUser(db, viewer.userId);
    await removeUser(db, peer.userId);
    if (hqUserId) await removeUser(db, hqUserId);
    await pool.end();
  }
});
