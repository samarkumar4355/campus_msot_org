/**
 * WCAG 2.x contrast helpers, used by the design-token contrast test (plan.md §15.3).
 * Pure functions with no DOM access, so they run in the Vitest `node` environment.
 */

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** Parses `#rgb` or `#rrggbb`. Anything else (rgba, named colours, var()) is rejected. */
export function parseHex(value: string): Rgb {
  const hex = value.trim().toLowerCase();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(hex);
  if (short) {
    const [, r = "", g = "", b = ""] = short;
    return { r: parseInt(r + r, 16), g: parseInt(g + g, 16), b: parseInt(b + b, 16) };
  }
  const long = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(hex);
  if (long) {
    const [, r = "", g = "", b = ""] = long;
    return { r: parseInt(r, 16), g: parseInt(g, 16), b: parseInt(b, 16) };
  }
  throw new Error(`Not a hex colour: ${value}`);
}

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Relative luminance per WCAG 2.x. */
export function relativeLuminance({ r, g, b }: Rgb): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** Contrast ratio between two hex colours, from 1 to 21. Order does not matter. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(parseHex(a));
  const lb = relativeLuminance(parseHex(b));
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

export type TokenMap = Record<string, string>;

/**
 * Collects `--name: value;` declarations from every innermost rule whose comma-separated selector
 * list contains `selector` exactly (e.g. `:root` or `.dark`), later rules overriding earlier ones.
 * Comments are stripped first. Throws if no rule matches.
 */
export function parseTokens(css: string, selector: string): TokenMap {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const tokens: TokenMap = {};
  let matched = false;
  for (const rule of clean.matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
    const [, selectorList = "", body = ""] = rule;
    if (!selectorList.split(",").some((s) => s.trim() === selector)) continue;
    matched = true;
    for (const decl of body.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) {
      const [, name, value] = decl;
      if (name && value) tokens[name] = value.trim().replace(/\s+/g, " ");
    }
  }
  if (!matched) throw new Error(`No "${selector}" rule found`);
  return tokens;
}

/** Resolves `var(--x)` chains (no fallbacks) against the token map. Throws on unknown or cyclic refs. */
export function resolveToken(tokens: TokenMap, name: string, seen: string[] = []): string {
  if (seen.includes(name))
    throw new Error(`Cyclic token reference: ${[...seen, name].join(" → ")}`);
  const value = tokens[name];
  if (value === undefined) throw new Error(`Unknown token --${name}`);
  const ref = /^var\(--([\w-]+)\)$/.exec(value);
  return ref?.[1] ? resolveToken(tokens, ref[1], [...seen, name]) : value;
}
