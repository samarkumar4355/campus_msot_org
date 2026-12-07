import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";

import { expect, test, type Page } from "@playwright/test";
import { eq, inArray } from "drizzle-orm";

import { ROUTE_MANIFEST } from "@campus-msot/core/authz";
import { schema } from "@campus-msot/db";

import { openOwnerDb, provisionUser, removeUser, signIn } from "./support/hq";
import { clearStudentPlatformData } from "./support/platform-cleanup";

function localLinks(html: string, baseURL: string): string[] {
  return [...html.matchAll(/(?:href="|<loc>)([^"<]+)/g)].flatMap((match) => {
    const raw = match[1]?.replaceAll("&amp;", "&");
    if (!raw) return [];
    const url = new URL(raw, baseURL);
    return url.origin === new URL(baseURL).origin ? [url.pathname] : [];
  });
}

test("anonymous manifest/sitemap crawl contains no student canaries; every private route redirects and production CSP uses fresh nonces", async ({
  request,
  baseURL,
}, testInfo) => {
  test.setTimeout(120_000);
  if (!baseURL) throw new Error("Missing browser base URL.");
  const { db, pool, env } = openOwnerDb();
  const tag = randomUUID().slice(0, 8);
  const actor = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `demo.crawler.${tag}@staff.mirai.test`,
    name: "DEMO crawler fixture",
  });
  const slug = `demo-crawler-${tag}`;
  let eventId: string | undefined;
  try {
    const students = await db
      .select({
        name: schema.student.fullName,
        email: schema.student.officialEmail,
        roll: schema.student.rollNo,
      })
      .from(schema.student);
    expect(students.length).toBeGreaterThanOrEqual(300);
    const canaries = students.flatMap((row) => [row.name, row.email, row.roll]);
    const [event] = await db
      .insert(schema.event)
      .values({
        slug,
        title: "DEMO public crawler event",
        descriptionMd: "Public event without student data.",
        category: "webinar",
        visibility: "public",
        speakerName: students[0]!.name,
        speakerConsent: false,
        registrationUrl: "https://events.mirai.test/register",
        startsAt: new Date("2027-03-01T10:00:00Z"),
        endsAt: new Date("2027-03-01T11:00:00Z"),
        createdBy: actor.userId,
        updatedBy: actor.userId,
      })
      .returning({ id: schema.event.id });
    if (!event) throw new Error("Missing crawler event.");
    eventId = event.id;
    const sitemap = await request.get("/sitemap.xml");
    expect(sitemap.status()).toBe(200);
    const sitemapText = await sitemap.text();
    expect(canaries.filter((value) => sitemapText.includes(value))).toEqual([]);
    const sitemapPaths = localLinks(sitemapText, baseURL);
    expect(sitemapPaths).toContain(`/events/${slug}`);
    expect(sitemapPaths.some((path) => /^\/(?:app|admin|hq|api)(?:\/|$)/.test(path))).toBe(false);
    const publicRoutes = ROUTE_MANIFEST.filter((route) =>
      ["public", "auth_public", "practice_reserved"].includes(route.zone),
    );
    const pending = [
      "/",
      ...sitemapPaths,
      ...publicRoutes.map((route) =>
        route.key === "route.public.event_detail" ? `/events/${slug}` : route.samplePath,
      ),
    ];
    const visited = new Set<string>();
    while (pending.length) {
      const path = pending.shift();
      if (!path || visited.has(path)) continue;
      visited.add(path);
      const response = await request.get(path, { maxRedirects: 0 });
      expect([200, 303, 307], path).toContain(response.status());
      const body = await response.text();
      expect(
        canaries.filter((value) => body.includes(value)),
        `${path}: student canary`,
      ).toEqual([]);
      const csp = response.headers()["content-security-policy"];
      expect(csp, path).toContain("'strict-dynamic'");
      expect(
        csp?.split(";").find((directive) => directive.trim().startsWith("script-src")),
      ).not.toContain("'unsafe-inline'");
      expect(response.headers()["x-content-type-options"]).toBe("nosniff");
      expect(response.headers()["referrer-policy"]).toBe("strict-origin-when-cross-origin");
      expect(response.headers()["x-frame-options"]).toBe("DENY");
      if (testInfo.project.name === "production") {
        expect(csp).not.toContain("'unsafe-eval'");
        expect(response.headers()["strict-transport-security"]).toContain("max-age=");
      }
      for (const link of localLinks(body, baseURL))
        if (sitemapPaths.includes(link) || publicRoutes.some((route) => route.samplePath === link))
          pending.push(link);
    }
    for (const route of ROUTE_MANIFEST.filter((entry) =>
      ["app", "admin", "hq"].includes(entry.zone),
    )) {
      const response = await request.get(route.samplePath, { maxRedirects: 0 });
      expect(response.status(), route.key).toBe(307);
      expect(new URL(response.headers().location!, baseURL).pathname).toBe("/login");
      expect(response.headers()["cache-control"]).toBe("private, no-store");
      expect(response.headers()["x-robots-tag"]).toContain("noindex");
      const body = await response.text();
      expect(
        canaries.filter((value) => body.includes(value)),
        route.key,
      ).toEqual([]);
    }
    const first = await request.get("/");
    const nonce = first.headers()["content-security-policy"]?.match(/'nonce-([^']+)'/)?.[1];
    expect(nonce).toBeTruthy();
    const html = await first.text();
    const scriptNonces = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)]
      .filter(
        (match) =>
          !/\bsrc=/.test(match[1]!) &&
          Boolean(match[2]?.trim()) &&
          !/type="application\/(?:ld\+)?json"/.test(match[1]!),
      )
      .map((match) => match[1]!.match(/\bnonce="([^"]+)"/)?.[1]);
    expect(scriptNonces.length).toBeGreaterThan(0);
    expect(scriptNonces.every((value) => value === nonce)).toBe(true);
    const second = await request.get("/", { headers: { "x-nonce": "DEMO-FORGED-NONCE" } });
    const secondNonce = second.headers()["content-security-policy"]?.match(/'nonce-([^']+)'/)?.[1];
    expect(secondNonce).not.toBe(nonce);
    expect(secondNonce).not.toBe("DEMO-FORGED-NONCE");
    await writeFile(
      testInfo.outputPath("crawler.json"),
      JSON.stringify(
        {
          publicPaths: [...visited].sort(),
          privateRoutes: ROUTE_MANIFEST.filter((route) =>
            ["app", "admin", "hq"].includes(route.zone),
          ).length,
          studentCanaries: students.length,
          nonceVerified: true,
        },
        null,
        2,
      ),
    );
  } finally {
    if (eventId) await db.delete(schema.event).where(eq(schema.event.id, eventId));
    await removeUser(db, actor.userId);
    await pool.end();
  }
});

const SHORT_XSS = "<svg/onload=window.__p24xss=1>";
const XSS = '<img src=x onerror="window.__p24xss=1"><script>window.__p24xss=1</script>';

async function escaped(page: Page, path: string, markers: readonly string[]): Promise<void> {
  await page.goto(path);
  for (const marker of markers)
    await expect(page.getByText(marker, { exact: false }).first()).toBeVisible();
  expect(
    await page.evaluate(() => (window as unknown as Record<string, unknown>).__p24xss),
  ).toBeUndefined();
  await expect(page.locator("[onerror], [onload]")).toHaveCount(0);
  expect(
    await page.evaluate(() =>
      Array.from(document.scripts).some(
        (script) => script.textContent?.trim() === "window.__p24xss=1",
      ),
    ),
  ).toBe(false);
}

test("stored free-text XSS is escaped in profile, all work kinds, reviews, opportunities, events, clubs and public landing cards", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  const { db, pool, env } = openOwnerDb();
  const tag = randomUUID().slice(0, 8);
  const user = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
    email: `demo.xss.${tag}@students.mirai.test`,
    name: "DEMO XSS owner",
  });
  let reviewerId: string | undefined;
  let studentId: string | undefined;
  const itemIds: string[] = [];
  let opportunityId: string | undefined;
  let eventId: string | undefined;
  let clubId: string | undefined;
  let cardId: string | undefined;
  try {
    const [campus] = await db
      .select()
      .from(schema.campus)
      .where(eq(schema.campus.slug, "ghaziabad"));
    if (!campus) throw new Error("Missing campus.");
    const [batch] = await db
      .select()
      .from(schema.batch)
      .where(eq(schema.batch.campusId, campus.id))
      .limit(1);
    if (!batch) throw new Error("Missing batch.");
    const [student] = await db
      .insert(schema.student)
      .values({
        userId: user.userId,
        campusId: campus.id,
        rollNo: `DEMO-XSS-${tag}`,
        fullName: `DEMO ${XSS}`,
        officialEmail: user.email,
        status: "active",
        activatedAt: new Date(),
      })
      .returning();
    if (!student) throw new Error("Missing student.");
    studentId = student.id;
    const [profile] = await db
      .insert(schema.studentProfile)
      .values({
        studentId,
        bio: XSS,
        skills: [SHORT_XSS],
        interests: [SHORT_XSS],
        track: SHORT_XSS,
        otherLinks: [{ label: SHORT_XSS, url: "https://example.test" }],
        githubUrl: "https://github.com/demo-xss",
        linkedinUrl: "https://linkedin.com/in/demo-xss",
        resumeUrl: "https://example.test/resume",
        profileCompletedAt: new Date(),
      })
      .returning({ slug: schema.studentProfile.profileSlug });
    if (!profile) throw new Error("Missing profile.");
    await db.insert(schema.enrolment).values({
      studentId,
      batchId: batch.id,
      startsOn: "2026-07-01",
      isActive: true,
      reason: "admission",
    });
    await db.insert(schema.externalAccount).values({
      studentId,
      platform: "leetcode",
      handle: `demo-xss-${tag}`,
      handleNormalized: `demo-xss-${tag}`,
      profileUrl: `https://leetcode.com/u/demo-xss-${tag}/`,
    });
    const reviewer = await provisionUser(db, env.BETTER_AUTH_SECRET!, {
      email: `demo.xss.review.${tag}@staff.mirai.test`,
      name: "DEMO XSS reviewer",
    });
    reviewerId = reviewer.userId;
    const kinds = [
      "project",
      "achievement",
      "certificate",
      "hackathon",
      "oss_evidence",
      "oss_program",
    ] as const;
    for (const kind of kinds) {
      const [item] = await db
        .insert(schema.workItem)
        .values({
          studentId,
          campusId: campus.id,
          kind,
          title: `${kind} ${XSS}`,
          status: "pending",
        })
        .returning();
      if (!item) throw new Error("Missing work item.");
      itemIds.push(item.id);
      await db.insert(schema.workReview).values({
        workItemId: item.id,
        itemVersion: item.version,
        reviewerUserId: reviewer.userId,
        decision: "rejected",
        studentReason: `Review feedback ${XSS}`,
        privateNote: "DEMO PRIVATE XSS NOTE",
      });
      await db
        .update(schema.workItem)
        .set({ status: "rejected" })
        .where(eq(schema.workItem.id, item.id));
      switch (kind) {
        case "project":
          await db.insert(schema.project).values({
            workItemId: item.id,
            shortDesc: XSS,
            longDesc: XSS,
            category: "personal",
            role: XSS,
            techTags: [XSS],
            liveUrl: "https://example.test",
            realUsersEvidence: XSS,
            team: [{ name: XSS, role: XSS }],
          });
          break;
        case "achievement":
          await db.insert(schema.achievement).values({
            workItemId: item.id,
            description: XSS,
            issuer: XSS,
            eventName: XSS,
            achievedOn: "2026-11-30",
            resultRank: XSS,
            category: XSS,
            proofUrl: "https://example.test",
          });
          break;
        case "certificate":
          await db.insert(schema.certificate).values({
            workItemId: item.id,
            issuer: XSS,
            area: XSS,
            grade: XSS,
            issuedOn: "2026-11-30",
            credentialId: XSS,
            verificationUrl: "https://example.test",
          });
          break;
        case "hackathon":
          await db.insert(schema.hackathonEntry).values({
            workItemId: item.id,
            eventName: XSS,
            organiser: XSS,
            level: "college",
            result: "participant",
            eventDate: "2026-11-30",
            proofUrl: "https://example.test",
          });
          break;
        case "oss_evidence":
          await db
            .insert(schema.ossEvidence)
            .values({ workItemId: item.id, prUrl: "https://example.test/pr", forge: "other" });
          break;
        case "oss_program":
          await db.insert(schema.ossProgram).values({
            workItemId: item.id,
            program: "other",
            year: 2026,
            org: XSS,
            proofUrl: "https://example.test",
          });
          break;
      }
    }
    const opportunity = await db.transaction(async (tx) => {
      const [opportunity] = await tx
        .insert(schema.opportunity)
        .values({
          category: "hackathon",
          title: XSS,
          organiser: XSS,
          descriptionMd: XSS,
          applyUrl: "https://example.test/apply",
          deadlineTz: "Asia/Kolkata",
          ownerScope: "campus",
          ownerCampusId: campus.id,
          publishStatus: "published",
          createdBy: user.userId,
          updatedBy: user.userId,
          locations: [SHORT_XSS],
          eligDegrees: [SHORT_XSS],
          eligBranches: [SHORT_XSS],
          eligRegions: [SHORT_XSS],
          requiredDocuments: [SHORT_XSS],
          eligGenderNote: XSS,
          skills: [XSS],
          eligibilityNotes: XSS,
          contact: XSS,
        })
        .returning();
      if (!opportunity) throw new Error("Missing opportunity.");
      await tx
        .insert(schema.opportunityTargetCampus)
        .values({ opportunityId: opportunity.id, campusId: campus.id });
      return opportunity;
    });
    opportunityId = opportunity.id;
    const [event] = await db
      .insert(schema.event)
      .values({
        slug: `demo-xss-${tag}`,
        title: XSS,
        descriptionMd: XSS,
        speakerName: XSS,
        speakerConsent: true,
        category: "webinar",
        visibility: "public",
        startsAt: new Date("2027-03-01T10:00:00Z"),
        endsAt: new Date("2027-03-01T11:00:00Z"),
        registrationUrl: "https://example.test",
        createdBy: user.userId,
        updatedBy: user.userId,
      })
      .returning();
    if (!event) throw new Error("Missing event.");
    eventId = event.id;
    const [club] = await db
      .insert(schema.club)
      .values({
        campusId: campus.id,
        slug: `demo-xss-${tag}`,
        name: XSS,
        category: "technical",
        description: XSS,
        mentors: [{ name: XSS, role: XSS }],
        createdBy: user.userId,
        updatedBy: user.userId,
      })
      .returning();
    if (!club) throw new Error("Missing club.");
    clubId = club.id;
    const [card] = await db
      .insert(schema.landingCard)
      .values({
        title: XSS,
        description: XSS,
        link: "/events",
        order: 0,
        active: true,
        createdBy: user.userId,
        updatedBy: user.userId,
      })
      .returning();
    if (!card) throw new Error("Missing card.");
    cardId = card.id;
    await escaped(page, `/events/${event.slug}`, [XSS]);
    await escaped(page, "/", [XSS]);
    await signIn(page, user);
    await expect(page).toHaveURL(/\/app$/);
    await escaped(page, `/app/students/${profile.slug}`, [XSS]);
    for (const id of itemIds) {
      await escaped(page, `/app/me/work/${id}`, [XSS, `Review feedback ${XSS}`]);
      await expect(page.getByText("DEMO PRIVATE XSS NOTE")).toHaveCount(0);
    }
    await escaped(page, `/app/opportunities/item/${opportunityId}`, [XSS]);
    await escaped(page, `/app/clubs/${club.slug}`, [XSS]);
    await writeFile(
      testInfo.outputPath("xss.json"),
      JSON.stringify(
        {
          workKinds: kinds,
          surfaces: ["profile", "work", "opportunity", "event", "club", "landing"],
          payload: XSS,
          executed: false,
        },
        null,
        2,
      ),
    );
  } finally {
    if (cardId) await db.delete(schema.landingCard).where(eq(schema.landingCard.id, cardId));
    if (clubId) await db.delete(schema.club).where(eq(schema.club.id, clubId));
    if (eventId) await db.delete(schema.event).where(eq(schema.event.id, eventId));
    if (opportunityId) {
      const id = opportunityId;
      await db.transaction(async (tx) => {
        await tx
          .delete(schema.opportunityTargetCampus)
          .where(eq(schema.opportunityTargetCampus.opportunityId, id));
        await tx.delete(schema.opportunity).where(eq(schema.opportunity.id, id));
      });
    }
    if (itemIds.length) {
      await db.delete(schema.workReview).where(inArray(schema.workReview.workItemId, itemIds));
      for (const table of [
        schema.project,
        schema.achievement,
        schema.certificate,
        schema.hackathonEntry,
        schema.ossEvidence,
        schema.ossProgram,
      ])
        await db.delete(table).where(inArray(table.workItemId, itemIds));
      await db.delete(schema.workItem).where(inArray(schema.workItem.id, itemIds));
    }
    if (studentId) {
      await clearStudentPlatformData(db, studentId);
      await db
        .delete(schema.readinessScoreCurrent)
        .where(eq(schema.readinessScoreCurrent.studentId, studentId));
      await db.delete(schema.enrolment).where(eq(schema.enrolment.studentId, studentId));
      await db.delete(schema.studentProfile).where(eq(schema.studentProfile.studentId, studentId));
      await db.delete(schema.student).where(eq(schema.student.id, studentId));
    }
    if (reviewerId) await removeUser(db, reviewerId);
    await removeUser(db, user.userId);
    await pool.end();
  }
});
