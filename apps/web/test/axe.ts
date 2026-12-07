import axe from "axe-core";
import { expect } from "vitest";

/**
 * Runs axe on a rendered container and fails on serious or critical violations. Colour contrast is
 * skipped because jsdom does not compute styles; token contrast is covered by tokens.test.ts and
 * rendered contrast by the Playwright axe scan.
 */
export async function expectNoSeriousAxeViolations(container: Element): Promise<void> {
  const result = await axe.run(container, {
    rules: { "color-contrast": { enabled: false }, region: { enabled: false } },
  });
  const serious = result.violations.filter(
    (v) => v.impact === "serious" || v.impact === "critical",
  );
  expect(
    serious.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(", ")})`),
  ).toEqual([]);
}
