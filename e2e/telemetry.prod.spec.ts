import { expect, test } from "@playwright/test";

test("browser Sentry sends release-tagged scrubbed errors to the local collector", async ({
  page,
  request,
}) => {
  await page.goto("/practice");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect
    .poll(
      async () => {
        await page.evaluate(() => {
          window.dispatchEvent(
            new ErrorEvent("error", {
              error: new Error("DEMO-private@example.test secret=DEMO-private-token"),
              message: "DEMO-private@example.test",
            }),
          );
        });
        const response = await request.get("http://localhost:3311/events");
        const envelopes = (await response.json()) as string[];
        return envelopes.filter((value) => value.includes('"platform":"javascript"')).length;
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThan(0);
  const response = await request.get("http://localhost:3311/events");
  const body = await response.text();
  expect(body).toContain("DEMO-e2e");
  expect(body).toContain("Application error");
  expect(body).not.toContain("DEMO-private");
  const script = await page.locator('script[src*="/_next/static/"]').first().getAttribute("src");
  expect(script).toBeTruthy();
  expect((await request.get(`${script}.map`)).status()).toBe(404);
});
