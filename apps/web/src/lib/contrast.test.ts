import { describe, expect, it } from "vitest";

import { contrastRatio, parseHex, parseTokens, relativeLuminance, resolveToken } from "./contrast";

describe("parseHex", () => {
  it("parses long and short hex, case-insensitively", () => {
    expect(parseHex("#4F46E5")).toEqual({ r: 79, g: 70, b: 229 });
    expect(parseHex(" #fff ")).toEqual({ r: 255, g: 255, b: 255 });
  });

  it("rejects non-hex values", () => {
    for (const bad of ["rgba(0,0,0,0.5)", "white", "#ffff", "var(--x)", "#gggggg"]) {
      expect(() => parseHex(bad)).toThrow(/Not a hex colour/);
    }
  });
});

describe("contrastRatio", () => {
  it("matches the WCAG reference points", () => {
    expect(relativeLuminance(parseHex("#000000"))).toBe(0);
    expect(relativeLuminance(parseHex("#ffffff"))).toBeCloseTo(1, 10);
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 10);
    expect(contrastRatio("#777777", "#777777")).toBe(1);
  });

  it("is symmetric and matches known values", () => {
    // WebAIM checker: #767676 on white is 4.54:1, #4f46e5 on white is 6.29:1.
    expect(contrastRatio("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
    expect(contrastRatio("#ffffff", "#4f46e5")).toBeCloseTo(6.29, 2);
    expect(contrastRatio("#4f46e5", "#ffffff")).toBe(contrastRatio("#ffffff", "#4f46e5"));
  });
});

describe("parseTokens / resolveToken", () => {
  const css = `
    /* --ignored: #000; */
    :root { --a: #111111; --b: var(--a); --shadow: 0 1px 2px
      rgba(0, 0, 0, 0.1); }
    .dark { --a: #eeeeee; }
    :root, .dark { --c: var(--b); }
    @layer base { body { --a: #ff0000; } }
  `;

  it("merges every rule whose selector list contains the selector", () => {
    expect(parseTokens(css, ":root")).toEqual({
      a: "#111111",
      b: "var(--a)",
      shadow: "0 1px 2px rgba(0, 0, 0, 0.1)",
      c: "var(--b)",
    });
    expect(parseTokens(css, ".dark")).toEqual({ a: "#eeeeee", c: "var(--b)" });
  });

  it("ignores comments and unrelated rules, and throws when nothing matches", () => {
    expect(parseTokens(css, ":root")).not.toHaveProperty("ignored");
    expect(() => parseTokens(css, ".missing")).toThrow(/No ".missing" rule/);
  });

  it("resolves var() chains and rejects unknown or cyclic references", () => {
    const tokens = { ...parseTokens(css, ":root"), ...parseTokens(css, ".dark") };
    expect(resolveToken(tokens, "c")).toBe("#eeeeee");
    expect(() => resolveToken({ x: "var(--nope)" }, "x")).toThrow(/Unknown token --nope/);
    expect(() => resolveToken({ x: "var(--y)", y: "var(--x)" }, "x")).toThrow(/Cyclic/);
  });
});
