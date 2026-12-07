import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { contrastRatio, parseTokens, resolveToken, type TokenMap } from "../lib/contrast";

/**
 * P3-AC-1: design tokens exist for light and dark, and every listed foreground/background pair meets
 * WCAG 2.2 AA (plan.md §15.3): text ≥ 4.5:1, UI elements (control borders, focus ring, status
 * borders) ≥ 3:1. Values are read from globals.css itself, so the test fails if a token drifts.
 */
const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8");

const light = parseTokens(css, ":root");
const themes: Record<"light" | "dark", TokenMap> = {
  light,
  // `.dark` sits on <html> next to `:root`, so dark = :root overridden by .dark.
  dark: { ...light, ...parseTokens(css, ".dark") },
};

const TEXT = 4.5;
const UI = 3;

const PAGE_SURFACES = ["background", "card-bg", "surface-raised"] as const;

const STATUS_SETS = [
  "success",
  "warning",
  "danger",
  "info",
  "neutral",
  "ready",
  "almost",
  "needs-work",
  "state-ok",
  "state-stale",
  "state-failed",
  "state-pending",
  "state-not-linked",
] as const;

interface Pair {
  fg: string;
  bg: string;
  min: number;
}

function pairs(): Pair[] {
  const list: Pair[] = [];
  for (const bg of PAGE_SURFACES) {
    for (const fg of ["foreground", "text-muted", "accent-text"]) list.push({ fg, bg, min: TEXT });
    for (const fg of ["border-strong", "focus-ring"]) list.push({ fg, bg, min: UI });
  }
  list.push(
    { fg: "on-primary", bg: "primary-solid", min: TEXT },
    { fg: "on-primary", bg: "primary-solid-hover", min: TEXT },
    { fg: "on-danger", bg: "danger-solid", min: TEXT },
  );
  for (const set of STATUS_SETS) {
    list.push(
      { fg: `${set}-fg`, bg: `${set}-bg`, min: TEXT },
      { fg: `${set}-fg`, bg: "background", min: TEXT },
      { fg: `${set}-fg`, bg: "card-bg", min: TEXT },
      { fg: `${set}-border`, bg: `${set}-bg`, min: UI },
      { fg: `${set}-border`, bg: "background", min: UI },
    );
  }
  return list;
}

describe.each(["light", "dark"] as const)("%s theme tokens", (theme) => {
  const tokens = themes[theme];

  it.each(pairs())("--$fg on --$bg ≥ $min:1", ({ fg, bg, min }) => {
    const ratio = contrastRatio(resolveToken(tokens, fg), resolveToken(tokens, bg));
    expect(ratio, `${theme}: --${fg} on --${bg} = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(
      min,
    );
  });

  it("defines every required token, each resolving to a value", () => {
    const required = [
      "background",
      "foreground",
      "card-bg",
      "card-border",
      "primary",
      "primary-hover",
      "text-muted",
      "surface",
      "surface-sunken",
      "surface-raised",
      "border-subtle",
      "border-strong",
      "overlay",
      "elevation-raised",
      "elevation-overlay",
      "focus-ring",
      ...STATUS_SETS.flatMap((s) => [`${s}-fg`, `${s}-bg`, `${s}-border`]),
    ];
    for (const name of required) expect(() => resolveToken(tokens, name), name).not.toThrow();
  });
});

describe("@theme inline mapping", () => {
  const mapped = parseTokens(css, "@theme inline");

  it("exposes every colour token as a Tailwind colour utility", () => {
    const colourTokens = Object.keys(light).filter((name) => !name.startsWith("elevation-"));
    for (const name of colourTokens) {
      expect(mapped[`color-${name}`], `--color-${name}`).toBe(`var(--${name})`);
    }
    expect(mapped["shadow-raised"]).toBe("var(--elevation-raised)");
    expect(mapped["shadow-overlay"]).toBe("var(--elevation-overlay)");
  });

  it("uses the plan.md §15.1 type scale and nothing else", () => {
    const scale = parseTokens(css, "@theme");
    const sizes = Object.entries(scale)
      .filter(([name]) => /^text-\w+$/.test(name))
      .map(([, value]) => parseFloat(value) * 16);
    expect(sizes).toEqual([12, 14, 16, 20, 24, 30, 36]);
    // Tailwind's default sizes are cleared, so off-scale utilities (text-lg, text-5xl) do not exist.
    expect(css).toMatch(/@theme\s*\{\s*--text-\*:\s*initial;/);
  });
});
