import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const WEB_ROOT = resolve(import.meta.dirname, "../..");
const WEB_SRC = resolve(WEB_ROOT, "src");

function collectSourceFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".next") continue;
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx|mts|cts|js|jsx|mjs)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

const DB_IMPORT_RE =
  /(?:from\s+["'](?:@campus-msot\/db(?:\/[^"']*)?|(?:\.\.?\/)+packages\/db(?:\/[^"']*)?)["']|require\s*\(\s*["']@campus-msot\/db(?:\/[^"']*)?["']\s*\)|import\s*\(\s*["']@campus-msot\/db(?:\/[^"']*)?["']\s*\))/;

describe("apps/web DAL import boundary (P5-AC-2)", () => {
  it("forbids importing @campus-msot/db or packages/db directly from apps/web/src", () => {
    const files = collectSourceFiles(WEB_SRC);
    expect(files.length).toBeGreaterThan(0);

    const violations: string[] = [];
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      if (DB_IMPORT_RE.test(content)) {
        violations.push(file);
      }
    }
    expect(violations).toEqual([]);
  });

  it("does not declare @campus-msot/db in apps/web/package.json", () => {
    const pkg = JSON.parse(readFileSync(resolve(WEB_ROOT, "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    expect(pkg.dependencies?.["@campus-msot/db"]).toBeUndefined();
    expect(pkg.devDependencies?.["@campus-msot/db"]).toBeUndefined();
  });
});
