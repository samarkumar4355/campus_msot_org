import { createHmac } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";

import { ROUTE_MANIFEST, type RouteManifestEntry } from "@campus-msot/core/authz";
import { schema } from "@campus-msot/db";

import { hardeningFixture, type HardeningFixture, type QaRole } from "./support/hardening";
import { E2E_PASSWORD, signIn } from "./support/hq";

let fixture: HardeningFixture;
const evidence: {
  key: string;
  role: string;
  theme: string;
  disposition: string;
  serious: string[];
}[] = [];
const templates = ROUTE_MANIFEST.filter((route) => route.appFile?.endsWith("page.tsx"));
const widths = [390, 768, 1024, 1440] as const;
const checkedLinks = new Set<string>();
const linkEvidence: { role: string; path: string; status: number }[] = [];

test.beforeAll(async () => {
  fixture = await hardeningFixture();
});
test.afterAll(async () => {
  await mkdir("test-results/hardening", { recursive: true });
  await writeFile(
    "test-results/hardening/axe.json",
    JSON.stringify(
      {
        templates: templates.map((route) => route.key),
        nonPageRoutes: ROUTE_MANIFEST.filter((route) => !route.appFile?.endsWith("page.tsx")).map(
          (route) => ({
            key: route.key,
            disposition:
              route.zone === "practice_reserved"
                ? "redirect checked by anonymous crawler"
                : "non-HTML endpoint checked by security/AUTHZ suites",
          }),
        ),
        evidence,
      },
      null,
      2,
    ),
  );
  await fixture?.cleanup();
  await writeFile("test-results/hardening/links.json", JSON.stringify(linkEvidence, null, 2));
});

async function auditLinks(page: Page, role: string): Promise<void> {
  const links = await page
    .locator("a[href]")
    .evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute("href") ?? ""));
  for (const href of links) {
    expect(href.trim(), "Empty link destination").not.toBe("");
    if (href.startsWith("#")) {
      expect(href.length, "Empty fragment link").toBeGreaterThan(1);
      expect(
        await page.evaluate((id) => Boolean(document.getElementById(id)), href.slice(1)),
        "Missing fragment target",
      ).toBe(true);
      continue;
    }
    const url = new URL(href, page.url());
    if (url.origin !== new URL(page.url()).origin) continue;
    const key = `${role}:${url.href}`;
    if (checkedLinks.has(key)) continue;
    checkedLinks.add(key);
    // Never follow a redirect to an external provider from this local link audit.
    for (let hop = 0; hop < 8; hop++) {
      const response = await page.request.get(url.href, { maxRedirects: 0 });
      linkEvidence.push({ role, path: url.pathname, status: response.status() });
      expect(response.status(), `Broken local link: ${role} ${url.pathname}`).toBeLessThan(400);
      const location = response.headers().location;
      if (response.status() < 300 || response.status() >= 400 || !location) break;
      const target = new URL(location, url);
      if (target.origin !== url.origin) break;
      expect(hop, `Local redirect loop: ${url.pathname}`).toBeLessThan(7);
      url.href = target.href;
    }
  }
}

function pathFor(route: RouteManifestEntry, role?: QaRole): string {
  const file = route.appFile ?? "";
  if (file.includes("students/[id]"))
    return route.samplePath.replace(/\/[^/]+$/, `/${fixture.studentId}`);
  if (file.includes("imports/[jobId]"))
    return route.samplePath.replace(
      /\/[^/]+$/,
      `/${fixture.jobIds[role === "president" ? "president" : role === "staff" ? "staff" : "hq"]}`,
    );
  if (file.includes("open-source/[handle]"))
    return route.samplePath.replace(/\/[^/]+$/, `/${fixture.handle}`);
  if (file.includes("clubs/[id]"))
    return route.samplePath.replace(/\/[^/]+$/, `/${fixture.clubId}`);
  if (file.includes("clubs/[slug]")) return `/app/clubs/${fixture.handle}`;
  if (file.includes("events/[id]"))
    return route.samplePath.replace(/\/[^/]+$/, `/${fixture.eventId}`);
  if (file.includes("events/[slug]")) return `/events/${fixture.eventSlug}`;
  if (file.includes("opportunities/") && file.includes("[id]"))
    return route.samplePath.replace(/\/[^/]+$/, `/${fixture.opportunityId}`);
  if (file.includes("work/[id]"))
    return `/app/me/work/${role === "president" ? fixture.presidentWorkId : fixture.workId}`;
  if (file.includes("students/[slug]")) return `/app/students/${fixture.profileSlug}`;
  if (route.key === "route.auth.activate_verify")
    return `/activate/verify?token=${fixture.activation}`;
  if (route.key === "route.auth.set_password") return `/set-password?token=${fixture.setToken}`;
  if (route.key === "route.auth.staff_accept") return `/staff/accept?token=${fixture.inviteToken}`;
  if (route.key === "route.auth.reset_password")
    return "/reset-password?token=DEMO-accessibility-reset";
  return route.samplePath;
}

async function login(page: Page, role: QaRole): Promise<void> {
  if (role === "hq")
    await fixture.db
      .update(schema.user)
      .set({ twoFactorEnabled: false })
      .where(eq(schema.user.id, fixture.users.hq.userId));
  await signIn(page, fixture.users[role]);
  await page.waitForURL(
    role === "hq" || role === "setup"
      ? /\/mfa\/setup$/
      : role === "staff" || role === "president"
        ? /\/admin$/
        : role === "onboarding"
          ? /\/app\/onboarding/
          : /\/app$/,
  );
  if (role === "hq") {
    // MFA enrollment itself is exercised by auth.spec.ts; reuse its fixture convention here.
    await fixture.db
      .update(schema.user)
      .set({ twoFactorEnabled: true })
      .where(eq(schema.user.id, fixture.users.hq.userId));
  }
}

async function scan(page: Page, key: string, role: string): Promise<void> {
  await page.waitForLoadState("networkidle");
  await auditLinks(page, role);
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    if (theme === "dark") await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    else await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
    await expect(page.locator("body")).toHaveCSS(
      "background-color",
      theme === "dark" ? "rgb(9, 13, 22)" : "rgb(255, 255, 255)",
    );
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    const serious = results.violations
      .filter((v) => v.impact === "serious" || v.impact === "critical")
      .map((v) => `${v.id}: ${v.nodes.map((node) => node.target.join(" ")).join(", ")}`);
    evidence.push({
      key,
      role,
      theme,
      disposition:
        key === "route.app.programming"
          ? "redirect verified; target scanned"
          : key === "route.app.modal_dismiss"
            ? "null parallel slot; host scanned without stale dialog"
            : "rendered template",
      serious,
    });
    expect.soft(serious, `${role} ${key} ${theme}`).toEqual([]);
  }
}

async function visit(page: Page, route: RouteManifestEntry, role?: QaRole): Promise<void> {
  if (route.key === "route.app.student_profile_modal") {
    await page.goto(`/app/students?q=${encodeURIComponent("DEMO QA member")}`);
    await page.locator(`a[href="/app/students/${fixture.profileSlug}"]`).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    return;
  }
  if (route.key === "route.app.programming") {
    const response = await page.request.get("/app/programming", { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(response.headers().location).toBe("/app/programming/leetcode");
    await page.goto("/app/programming/leetcode");
    return;
  }
  const path = pathFor(route, role);
  const response = await page.goto(path);
  expect(response?.status(), route.key).toBe(200);
  expect(new URL(page.url()).pathname, `${route.key} must render its own template`).toBe(
    new URL(path, "http://localhost").pathname,
  );
  await expect(page.locator("main")).toBeVisible();
  await expect(page.getByText("Application error:", { exact: false })).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: /page (?:not found|could not be found)/i }),
    route.key,
  ).toHaveCount(0);
}

for (const role of ["member", "staff", "president", "hq"] as const) {
  test(`manifest axe: ${role} zone templates in both themes`, async ({ page }) => {
    test.setTimeout(600_000);
    await login(page, role);
    const zones =
      role === "hq"
        ? ["hq"]
        : role === "staff"
          ? ["admin"]
          : role === "president"
            ? ["admin", "app"]
            : ["app"];
    for (const route of templates.filter(
      (route) => zones.includes(route.zone) && route.key !== "route.app.onboarding",
    )) {
      await test.step(route.key, async () => {
        await visit(page, route, role);
        // The parallel catch-all intentionally renders null; verify its host and no stale dialog.
        if (route.key === "route.app.modal_dismiss")
          await expect(page.getByRole("dialog")).toHaveCount(0);
        await scan(page, route.key, role);
        if (route.key === "route.app.student_profile_modal") await page.keyboard.press("Escape");
      });
    }
  });
}

test("manifest axe: public and authentication templates, including token forms and signed-in states", async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(600_000);
  for (const route of templates.filter((route) => ["public", "auth_public"].includes(route.zone))) {
    const role =
      route.key === "route.auth.mfa_setup"
        ? "setup"
        : route.key === "route.auth.reauth"
          ? "member"
          : undefined;
    const context = await browser.newContext({ baseURL });
    const current = await context.newPage();
    try {
      if (role) await login(current, role);
      await visit(current, route);
      if (
        [
          "route.auth.activate_verify",
          "route.auth.set_password",
          "route.auth.staff_accept",
          "route.auth.reset_password",
        ].includes(route.key)
      )
        await expect(current.getByLabel(/(?:New password|Password)/).first()).toBeVisible();
      await scan(current, route.key, role ?? "anonymous");
    } finally {
      await context.close();
    }
  }
  await login(page, "onboarding");
  const route = templates.find((route) => route.key === "route.app.onboarding");
  if (!route) throw new Error("Missing onboarding manifest entry.");
  for (const step of [1, 2, 3]) {
    await page.goto(`/app/onboarding?step=${step}`);
    expect(new URL(page.url()).pathname).toBe("/app/onboarding");
    await expect(page.getByRole("heading", { name: new RegExp(`^Step ${step}:`) })).toBeVisible();
    await scan(page, route.key, `onboarding-step-${step}`);
  }
  expect(new Set(evidence.map((row) => row.key)).size).toBe(templates.length);
});

for (const role of ["member", "staff", "hq"] as const) {
  test(`responsive screenshots and targets: ${role} at 390/768/1024/1440`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(300_000);
    await login(page, role);
    const paths =
      role === "member"
        ? [
            "/app",
            "/app/students",
            "/app/me/work",
            "/app/programming/codeforces",
            "/app/opportunities",
          ]
        : role === "staff"
          ? ["/admin", "/admin/verification", "/admin/students"]
          : ["/hq", "/hq/academics", "/hq/rankings/codeforces"];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      for (const path of paths) {
        const response = await page.goto(path);
        expect(response?.status()).toBe(200);
        await page.waitForLoadState("networkidle");
        if (path === "/hq/academics" && width === 390) {
          const grid = page.getByRole("region", { name: "Scrollable SGPA table" });
          expect(
            await grid.evaluate((element) => element.scrollWidth - element.clientWidth),
          ).toBeLessThanOrEqual(1);
          await scan(page, "route.hq.academics", "hq-mobile-cards");
          await page.emulateMedia({ colorScheme: "light" });
          await expect(page.locator("body")).toHaveCSS("background-color", "rgb(255, 255, 255)");
        }
        const overflow = await page.evaluate(() => ({
          viewport: innerWidth,
          document: document.documentElement.scrollWidth,
        }));
        expect
          .soft(overflow.document, `${path} at ${width}: document overflow`)
          .toBeLessThanOrEqual(overflow.viewport + 1);
        const targets = await page
          .locator('button, input:not([type="hidden"]), select, textarea, a')
          .evaluateAll((elements) =>
            elements.flatMap((element) => {
              const target =
                element instanceof HTMLInputElement && ["checkbox", "radio"].includes(element.type)
                  ? (element.labels?.[0] ?? element)
                  : element;
              const labelRect = target.getBoundingClientRect();
              const ownRect = element.getBoundingClientRect();
              const r = ownRect.width >= 24 && ownRect.height >= 24 ? ownRect : labelRect;
              const style = getComputedStyle(element);
              if (
                !element.checkVisibility() ||
                (element.classList.contains("sr-only") && element !== document.activeElement) ||
                r.width === 0 ||
                r.height === 0 ||
                style.visibility === "hidden" ||
                style.clip === "rect(0px, 0px, 0px, 0px)" ||
                (element.tagName === "A" && element.closest("p")) ||
                element.closest("[inert]")
              )
                return [];
              // WCAG 2.5.8 allows inline links; stand-alone controls need a 24px target.
              return r.width < 24 || r.height < 24
                ? [
                    {
                      element: element.tagName,
                      label:
                        element.getAttribute("aria-label") ??
                        element.textContent?.trim().slice(0, 60),
                      width: r.width,
                      height: r.height,
                    },
                  ]
                : [];
            }),
          );
        expect.soft(targets, `${path} at ${width}: target size`).toEqual([]);
        await page.screenshot({
          path: testInfo.outputPath(`${role}-${path.replaceAll("/", "-")}-${width}.png`),
          fullPage: true,
        });
      }
    }
  });
}

async function tabTo(page: Page, target: Locator, maximum: number = 180): Promise<void> {
  await expect(target).toBeVisible();
  for (let n = 0; n < maximum; n++) {
    await page.keyboard.press("Tab");
    if (await target.evaluate((element) => element === document.activeElement)) {
      const focus = await target.evaluate((element) => ({
        width: getComputedStyle(element).outlineWidth,
        style: getComputedStyle(element).outlineStyle,
      }));
      expect(Number.parseFloat(focus.width)).toBeGreaterThanOrEqual(2);
      expect(focus.style).not.toBe("none");
      return;
    }
  }
  throw new Error("Keyboard target was not reachable through Tab order.");
}

test("keyboard: activation form, skip link and linked validation errors", async ({ page }) => {
  await page.goto(`/activate/verify?token=${fixture.activation}`);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to main content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main-content")).toBeFocused();
  await tabTo(page, page.getByLabel(/^Roll number(?:\s*\(required\))?$/));
  await page.keyboard.press("Tab");
  await expect(page.getByLabel(/^Password(?:\s*\(required\))?$/)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel(/^Confirm password(?:\s*\(required\))?$/)).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByLabel(/^Roll number(?:\s*\(required\))?$/)).toHaveAttribute(
    "aria-invalid",
    "true",
  );
});

test("keyboard: onboarding required links, optional step and preview", async ({ page }) => {
  test.setTimeout(90_000);
  await login(page, "onboarding");
  for (const [label, value] of [
    [/^GitHub/, `${fixture.handle}-onboarding`],
    [/^LinkedIn/, `https://linkedin.com/in/${fixture.handle}-onboarding`],
  ] as const) {
    await tabTo(page, page.getByRole("textbox", { name: label }));
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.insertText(value);
  }
  await tabTo(page, page.getByRole("button", { name: "Save and continue", exact: true }));
  await page.keyboard.press("Enter");
  await page.waitForURL(/step=2/);
  await tabTo(page, page.getByRole("link", { name: "Skip for now", exact: true }));
  await page.keyboard.press("Enter");
  await page.waitForURL(/step=3/);
  await tabTo(page, page.getByRole("button", { name: "Finish and open the portal", exact: true }));
});

test("keyboard: My Work form and error summary", async ({ page }) => {
  test.setTimeout(90_000);
  await login(page, "member");
  await page.goto("/app/me/work/new?kind=project");
  await tabTo(page, page.getByLabel(/^Title(?:\s*\(required\))?$/));
  await page.keyboard.insertText("DEMO keyboard project draft");
  await tabTo(page, page.getByRole("button", { name: "Submit for review", exact: true }));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toBeVisible();
  await tabTo(page, page.getByRole("link", { name: "Back to My Work", exact: true }));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/me\/work$/);
});

test("keyboard: verification queue and review controls", async ({ page }) => {
  test.setTimeout(90_000);
  await login(page, "staff");
  await page.goto("/admin/verification");
  await tabTo(page, page.getByRole("link", { name: "DEMO QA keyboard project", exact: true }));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Review panel" })).toBeVisible();
  await tabTo(page, page.getByLabel(/^Student-visible reason(?:\s*\(required\))?$/));
  await page.keyboard.insertText("DEMO keyboard feedback");
  await tabTo(page, page.getByRole("button", { name: "Reject", exact: true }));
  await page.keyboard.press("Shift+Tab");
  await expect(page.getByRole("button", { name: "Verify", exact: true })).toBeFocused();
});

test("keyboard: academic grid Tab, arrows, invalid value and review dialog", async ({ page }) => {
  test.setTimeout(90_000);
  await login(page, "hq");
  const [enrolment] = await fixture.db
    .select()
    .from(schema.enrolment)
    .where(eq(schema.enrolment.studentId, fixture.studentId));
  const [student] = await fixture.db
    .select()
    .from(schema.student)
    .where(eq(schema.student.id, fixture.studentId));
  const [session] = await fixture.db
    .select()
    .from(schema.academicSession)
    .where(eq(schema.academicSession.isCurrent, true));
  if (!enrolment || !student || !session) throw new Error("Missing grid fixture.");
  await page.goto(
    `/hq/academics?campusId=${student.campusId}&batchId=${enrolment.batchId}&sessionId=${session.id}`,
  );
  const cell = (label: string) =>
    page.getByRole("textbox", { name: `${student.rollNo} ${label}`, exact: true });
  await tabTo(page, cell("10th %"));
  await page.keyboard.insertText("85");
  await page.keyboard.press("Tab");
  await expect(cell("12th %")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(cell("CGPA")).toBeFocused();
  await page.keyboard.insertText("11");
  await expect(cell("CGPA")).toHaveAttribute("aria-invalid", "true");
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.insertText("8.5");
  await tabTo(
    page,
    page.getByRole("button", { name: `History for ${student.rollNo}`, exact: true }),
  );
  await tabTo(page, page.getByRole("button", { name: "Review changes", exact: true }), 600);
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Review academic changes" });
  await expect(dialog).toBeVisible();
  for (let n = 0; n < 8; n++) {
    await page.keyboard.press("Tab");
    expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Review changes", exact: true })).toBeFocused();
});

test("keyboard: rankings metric and filter submission", async ({ page }) => {
  await login(page, "hq");
  await page.goto("/hq/rankings/codeforces");
  await tabTo(page, page.getByLabel(/^Ranking metric/));
  await page.keyboard.press("m");
  await expect(page.getByLabel(/^Ranking metric/)).toHaveValue("maxRating");
  await tabTo(page, page.getByRole("button", { name: "Apply filters", exact: true }));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/sort=maxRating/);
});

test("keyboard: opportunity filters open, apply, reopen and close", async ({ page }) => {
  await login(page, "member");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/opportunities");
  const filters = page.locator("summary").filter({ hasText: /^Filters$/ });
  await tabTo(page, filters);
  await page.keyboard.press("Enter");
  await tabTo(page, page.getByLabel(/^Keyword(?:\s*\(required\))?$/));
  await page.keyboard.insertText("DEMO QA");
  await tabTo(page, page.getByRole("button", { name: "Apply filters", exact: true }));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/keyword=DEMO/);
  await tabTo(page, filters);
  await page.keyboard.press("Enter");
  await expect(page.getByLabel(/^Keyword(?:\s*\(required\))?$/)).toHaveValue("DEMO QA");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel(/^Keyword(?:\s*\(required\))?$/)).not.toBeVisible();
});

test("axe: enrolled MFA setup and genuine sign-in challenge in both methods", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  await login(page, "setup");
  await page.getByLabel(/^Current password(?:\s*\(required\))?$/).fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Continue to authenticator setup", exact: true }).click();
  await expect(page.getByRole("img", { name: "Authenticator setup QR code" })).toBeVisible();
  const secret = (await page.getByTestId("totp-manual-secret").textContent())?.trim();
  if (!secret || !/^[A-Z2-7]+$/.test(secret)) throw new Error("Missing valid DEMO TOTP setup key.");
  await scan(page, "route.auth.mfa_setup", "authenticator-key");
  const remaining = 30_000 - (Date.now() % 30_000);
  if (remaining < 2000) await new Promise((resolve) => setTimeout(resolve, remaining + 50));
  const bits = [...secret]
    .map((char) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(char).toString(2).padStart(5, "0"))
    .join("");
  const key = Buffer.from([...bits.matchAll(/.{8}/g)].map((match) => Number.parseInt(match[0], 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac("sha1", key).update(counter).digest();
  const offset = digest[digest.length - 1]! & 15;
  const code = String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
  await page.getByLabel(/^6-digit authenticator code(?:\s*\(required\))?$/).fill(code);
  await page
    .getByRole("button", { name: "Verify and activate authenticator", exact: true })
    .click();
  await expect(page).toHaveURL(/\/$/);
  await context.clearCookies();
  await signIn(page, fixture.users.setup);
  await page.waitForURL(/\/mfa\/verify/);
  await expect(page.getByLabel(/^6-digit authenticator code(?:\s*\(required\))?$/)).toBeVisible();
  await scan(page, "route.auth.mfa_verify", "challenge-totp");
  await page.getByRole("radio", { name: "Recovery backup code", exact: true }).click();
  await expect(
    page.getByRole("textbox", { name: /^Recovery backup code(?:\s*\(required\))?$/ }),
  ).toBeVisible();
  await scan(page, "route.auth.mfa_verify", "challenge-backup");
});
