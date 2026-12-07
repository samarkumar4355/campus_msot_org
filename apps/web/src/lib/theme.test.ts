import { describe, expect, it } from "vitest";

import { THEME_SCRIPT, isThemePreference, resolveTheme } from "./theme";

/** Runs THEME_SCRIPT against a minimal stand-in for window/document and returns what it applied. */
function runScript(opts: { stored?: string | null; storageThrows?: boolean; systemDark: boolean }) {
  const classes = new Set<string>(["font-var"]);
  const root = {
    classList: {
      toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)),
    },
    style: { colorScheme: "" },
  };
  const localStorage = {
    getItem: () => {
      if (opts.storageThrows) throw new Error("SecurityError");
      return opts.stored ?? null;
    },
  };
  const window = {
    matchMedia: (q: string) => ({ matches: opts.systemDark && q.includes("dark") }),
  };
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- evaluating our own constant
  const script = new Function("window", "document", "localStorage", THEME_SCRIPT) as (
    ...args: unknown[]
  ) => void;
  script(window, { documentElement: root }, localStorage);
  return {
    dark: classes.has("dark"),
    keptOtherClasses: classes.has("font-var"),
    scheme: root.style.colorScheme,
  };
}

describe("THEME_SCRIPT", () => {
  it("follows the system setting when nothing is stored", () => {
    expect(runScript({ systemDark: true })).toEqual({
      dark: true,
      keptOtherClasses: true,
      scheme: "dark",
    });
    expect(runScript({ systemDark: false })).toEqual({
      dark: false,
      keptOtherClasses: true,
      scheme: "light",
    });
  });

  it("applies a stored preference over the system setting", () => {
    expect(runScript({ stored: "dark", systemDark: false }).dark).toBe(true);
    expect(runScript({ stored: "light", systemDark: true })).toMatchObject({
      dark: false,
      scheme: "light",
    });
  });

  it("ignores unknown stored values and blocked storage, falling back to system", () => {
    expect(runScript({ stored: "purple", systemDark: true }).dark).toBe(true);
    expect(runScript({ stored: "<script>", systemDark: false }).dark).toBe(false);
    expect(runScript({ storageThrows: true, systemDark: true }).dark).toBe(true);
  });

  it("is plain ES5 (no arrow functions, let/const or template literals)", () => {
    expect(THEME_SCRIPT).not.toMatch(/=>|\blet\b|\bconst\b|`/);
  });
});

describe("resolveTheme / isThemePreference", () => {
  it("resolves system against the OS setting", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("accepts only the three preferences", () => {
    for (const ok of ["system", "light", "dark"]) expect(isThemePreference(ok)).toBe(true);
    for (const bad of ["", "Dark", null, 1, undefined]) expect(isThemePreference(bad)).toBe(false);
  });
});
