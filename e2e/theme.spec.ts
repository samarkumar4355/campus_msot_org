import { expect, test, type Page } from "@playwright/test";

/**
 * No-flash theme checks (plan.md §15.1, Prompt 3.2 gate). The init script records the <html> class
 * and colour scheme at the moment <body> is first inserted, i.e. before anything in the body can
 * paint. If the inline theme script did not run in <head>, the recorded state would be the server
 * default (light) and the test would fail.
 */
async function recordThemeAtBodyInsert(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __themeAtBody?: { dark: boolean; scheme: string } };
    const record = () => {
      if (w.__themeAtBody || !document.body) return false;
      const root = document.documentElement;
      w.__themeAtBody = { dark: root.classList.contains("dark"), scheme: root.style.colorScheme };
      return true;
    };
    if (!record()) {
      const observer = new MutationObserver(() => {
        if (record()) observer.disconnect();
      });
      observer.observe(document, { childList: true, subtree: true });
    }
  });
}

async function themeAtBody(page: Page) {
  return page.evaluate(
    () =>
      (window as unknown as { __themeAtBody?: { dark: boolean; scheme: string } }).__themeAtBody,
  );
}

const DARK_BG = "rgb(9, 13, 22)";
const LIGHT_BG = "rgb(255, 255, 255)";

test.describe("theme", () => {
  test("stored dark preference is applied before the body paints", async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("theme", "dark");
    });
    await recordThemeAtBodyInsert(page);
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");

    expect(await themeAtBody(page)).toEqual({ dark: true, scheme: "dark" });
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await expect(page.locator("body")).toHaveCSS("background-color", DARK_BG);
    await expect(page.getByRole("button", { name: "Dark" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  test("with no stored preference it follows the system setting", async ({ page }) => {
    await recordThemeAtBodyInsert(page);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");
    expect(await themeAtBody(page)).toEqual({ dark: true, scheme: "dark" });
    await expect(page.getByRole("button", { name: "System" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
  });

  test("toggle switches theme, persists across reloads and back to system", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    await expect(page.locator("body")).toHaveCSS("background-color", LIGHT_BG);

    await page.getByRole("button", { name: "Dark" }).click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await expect(page.locator("body")).toHaveCSS("background-color", DARK_BG);
    expect(await page.evaluate(() => localStorage.getItem("theme"))).toBe("dark");

    await recordThemeAtBodyInsert(page);
    await page.reload();
    expect(await themeAtBody(page)).toEqual({ dark: true, scheme: "dark" });

    await page.getByRole("button", { name: "System" }).click();
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
    expect(await page.evaluate(() => localStorage.getItem("theme"))).toBeNull();
  });

  test("toggle is keyboard operable", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    await page.getByRole("button", { name: "Light" }).focus();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Dark" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  });
});
