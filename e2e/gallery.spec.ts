import { join } from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * /dev gallery (dev server with ENABLE_DEV_ROUTES=true). P3-AC-5: axe finds no serious or critical
 * violations, in light and dark themes; screenshots at 390, 768, 1024 and 1440 px. Also the
 * keyboard paths and responsive behaviour that the Phase 3 audit traces.
 */
const PAGES = [
  "/dev/components",
  "/dev/shells/public",
  "/dev/shells/member",
  "/dev/shells/admin",
  "/dev/shells/hq",
] as const;
const WIDTHS = [390, 768, 1024, 1440] as const;

async function seriousViolations(page: Page) {
  await page.waitForLoadState("networkidle");
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map(
      (v) =>
        `${v.id} (${v.impact}): ${v.help} → ${v.nodes
          .map((n) => n.target.join(" "))
          .slice(0, 5)
          .join(", ")}`,
    );
}

async function setTheme(page: Page, theme: "light" | "dark") {
  await page.addInitScript((t) => {
    localStorage.setItem("theme", t);
  }, theme);
}

test.describe("dev gallery", () => {
  for (const path of PAGES) {
    for (const theme of ["light", "dark"] as const) {
      test(`${path} has no serious axe violations (${theme})`, async ({ page }) => {
        await setTheme(page, theme);
        const response = await page.goto(path);
        expect(response?.status()).toBe(200);
        await expect(page.getByRole("note").first()).toContainText(/dev sample/i);
        expect(await seriousViolations(page)).toEqual([]);
      });
    }
  }

  test("responsive screenshots at 390, 768, 1024 and 1440 px without horizontal overflow", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "one run covers every width");
    test.setTimeout(120_000);
    for (const path of PAGES) {
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(path);
        await expect(page.getByRole("note").first()).toContainText(/dev sample/i);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, `${path} at ${width}px`).toBeLessThanOrEqual(0);
        const name = `${path.replaceAll("/", "_").replace(/^_/, "")}-${width}.png`;
        const file = join(testInfo.project.outputDir, "gallery", name);
        await page.screenshot({ path: file, fullPage: true });
        await testInfo.attach(name, { path: file, contentType: "image/png" });
      }
    }
  });

  test("DataTable: table from 640 px, stacked cards below, URL keeps the list state", async ({
    page,
  }, testInfo) => {
    await page.goto("/dev/components");
    const table = page.getByRole("table", { name: "Sample students" });
    const cards = page.getByRole("list", { name: "Sample students" });
    if (testInfo.project.name === "mobile-390") {
      await expect(cards).toBeVisible();
      await expect(table).toBeHidden();
      await cards.getByRole("listitem").first().getByText("More details").click();
      await expect(
        cards.getByRole("listitem").first().getByText("Campus", { exact: true }),
      ).toBeVisible();
      await page.getByRole("combobox", { name: "Sort by" }).selectOption("solved:desc");
      await expect(page).toHaveURL(/sort=solved&dir=desc/);
      await page.getByRole("button", { name: /^Filters/ }).click();
      const sheet = page.getByRole("dialog", { name: "Filters" });
      await sheet.getByRole("combobox", { name: "Campus" }).selectOption("Campus B");
      await sheet.getByRole("button", { name: "Show results" }).click();
      await expect(page).toHaveURL(/campus=Campus\+B/);
      await expect(
        page.getByRole("button", { name: "Remove filter Campus: Campus B" }).first(),
      ).toBeVisible();
    } else {
      await expect(table).toBeVisible();
      await expect(cards).toBeHidden();
      await table
        .getByRole("columnheader", { name: /Problems solved/ })
        .getByRole("button")
        .click();
      await expect(page).toHaveURL(/sort=solved/);
      await expect(table.getByRole("columnheader", { name: /Problems solved/ })).toHaveAttribute(
        "aria-sort",
        "ascending",
      );
      await page
        .getByRole("navigation", { name: "Pagination" })
        .getByRole("button", { name: "Next" })
        .click();
      await expect(page).toHaveURL(/page=2/);
      await page.reload();
      await expect(page.getByText("Showing 11–20 of 57")).toBeVisible();
    }
  });

  test("keyboard: dialog traps and restores focus; tabs; menu; form errors are announced", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "keyboard path runs on desktop");
    await page.goto("/dev/components");

    // Dialog: open with Enter, Tab cycles inside, Escape closes, focus returns.
    const trigger = page.getByRole("button", { name: "Open modal" });
    await trigger.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Edit display name" });
    await expect(dialog).toBeVisible();
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press("Tab");
      expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();

    // Tabs: arrow keys move and activate.
    await page.getByRole("tab", { name: "Overview" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Programming" })).toBeFocused();
    await expect(page.getByRole("tabpanel")).toHaveText("DEV SAMPLE programming panel.");

    // Menu: open from the keyboard, Escape returns focus.
    const menuButton = page.getByRole("button", { name: "Actions menu" });
    await menuButton.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem", { name: "Edit" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menuButton).toBeFocused();

    // Form: empty submit → server action returns errors → focused alert, fields described.
    await page.getByRole("button", { name: "Validate on the server" }).focus();
    await page.keyboard.press("Enter");
    const alert = page
      .getByRole("alert")
      .filter({ hasText: "Please correct the highlighted fields." });
    await expect(alert).toBeFocused();
    await expect(page.getByRole("textbox", { name: /Full name/ })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await expect(page.getByRole("textbox", { name: /Full name/ })).toHaveAccessibleDescription(
      /Enter at least 2 characters/,
    );
    await alert.getByRole("link", { name: /Full name/ }).click();
    await expect(page.getByRole("textbox", { name: /Full name/ })).toBeFocused();
  });

  test("dark theme toggle on the gallery applies without reload", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/dev/components");
    await page
      .getByRole("group", { name: "Colour theme" })
      .getByRole("button", { name: "Dark" })
      .click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  });
});
