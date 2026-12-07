import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, type TestInfo } from "@playwright/test";

interface ProfileFlowInput {
  readonly email: string;
  readonly rollNo: string;
  readonly codeforces: string;
}

export async function editProfileAndVerify(
  page: Page,
  testInfo: TestInfo,
  input: ProfileFlowInput,
): Promise<void> {
  await page.getByRole("link", { name: /^Edit Profile/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Edit Profile" })).toBeVisible();
  for (const label of [
    "Roll number",
    "Campus",
    "Academic data",
    "Admin role",
    "Review state",
    "Mentor rating",
  ]) {
    await expect(page.getByRole("textbox", { name: label, exact: true })).toHaveCount(0);
  }
  await expect(page.getByText(input.rollNo, { exact: true })).toBeVisible();
  await page.getByLabel(/^Bio/).fill("DEMO profile edited after onboarding.");
  await page.getByLabel(/^Skills/).fill("TypeScript, PostgreSQL");
  await page.getByLabel(/^Interests/).fill("Accessibility, Databases");
  await page
    .getByRole("textbox", { name: /^Codeforces/ })
    .fill(`codeforces.com/profile/${input.codeforces}`);
  await expect(
    page.getByText(`✓ https://codeforces.com/profile/${input.codeforces}`),
  ).toBeVisible();
  await page.getByLabel(/^Other links/).fill("Bad | http://insecure.example.test");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Please correct" })).toContainText(
    /https/i,
  );
  await expect(page.getByLabel(/^Bio/)).toHaveValue("DEMO profile edited after onboarding.");
  await page
    .getByLabel(/^Other links/)
    .fill("DEMO blog | https://blog.example.test/?utm_source=demo");
  await page.getByLabel("Share my resume link with other students").uncheck();
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Profile saved." })).toBeVisible();
  const preview = page.getByTestId("member-preview");
  await expect(preview).toContainText("DEMO profile edited after onboarding.");
  await expect(preview).toContainText("Accessibility, Databases");
  await expect(preview.getByRole("link", { name: /^Codeforces \(/ })).toHaveAttribute(
    "href",
    `https://codeforces.com/profile/${input.codeforces}`,
  );
  await expect(preview.getByRole("link", { name: /^DEMO blog \(/ })).toHaveAttribute(
    "href",
    "https://blog.example.test/",
  );
  await expect(preview.getByRole("link", { name: /^Resume \(/ })).toHaveCount(0);
  for (const secret of [input.email, input.rollNo, "+919812345678"])
    await expect(preview).not.toContainText(secret);
  await page.reload();
  await expect(page.getByRole("textbox", { name: /^Codeforces/ })).toHaveValue(
    `https://codeforces.com/profile/${input.codeforces}`,
  );
  await expect(page.getByLabel("Share my resume link with other students")).not.toBeChecked();
  await page.getByLabel("Share my resume link with other students").check();
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(preview.getByRole("link", { name: /^Resume \(/ })).toBeVisible();
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    results.violations
      .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
      .map((violation) => violation.id),
  ).toEqual([]);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1),
  ).toBe(false);
  expect(
    await page
      .locator("main input:not([type=hidden]):not([type=checkbox]), main textarea, main select")
      .evaluateAll((controls) =>
        controls
          .filter((control) => {
            const bounds = control.getBoundingClientRect();
            const section = control.closest("section")?.getBoundingClientRect();
            return section && (bounds.left < section.left + 8 || bounds.right > section.right - 8);
          })
          .map((control) => control.id),
      ),
  ).toEqual([]);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.getByRole("heading", { level: 1, name: "Edit Profile" })).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath("edit-profile.png"), fullPage: true });
  const codeforces = page.getByTestId("codeforces-card");
  await expect(codeforces.getByRole("link")).toHaveAttribute(
    "href",
    `https://codeforces.com/profile/${input.codeforces}`,
  );
  await expect(codeforces.locator("[data-state]")).toHaveCount(1);
  await expect(codeforces).toContainText("Max rank title");
  for (let i = 0; i < 3; i++) {
    await codeforces.getByRole("button", { name: "Resync now", exact: true }).click();
    await expect(page).toHaveURL(/resync=1/);
    await expect(
      page.getByRole("status").filter({ hasText: "Codeforces sync requested." }),
    ).toBeVisible();
  }
  await codeforces.getByRole("button", { name: "Resync now", exact: true }).click();
  await expect(codeforces.getByRole("alert")).toContainText("Resync limit reached (3 per hour)");
}
