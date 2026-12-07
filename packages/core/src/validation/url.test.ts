import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { ValidationError } from "../authz/errors";
import {
  MAX_EXTERNAL_URL_LENGTH,
  parseSafeHttpsUrl,
  safeHttpsUrl,
  safeHttpsUrlSchema,
} from "./url";

const REPO_ROOT = resolve(import.meta.dirname, "../../../..");

describe("safeHttpsUrl (PRIV-06)", () => {
  it("accepts https URLs and strips tracking query parameters while keeping functional params", () => {
    expect(
      safeHttpsUrl(
        "https://drive.google.com/file/d/abc123/view?usp=sharing&utm_source=linkedin&utm_medium=social&fbclid=xyz&gclid=123",
      ),
    ).toBe("https://drive.google.com/file/d/abc123/view?usp=sharing");

    expect(
      safeHttpsUrl("https://github.com/octocat?tab=repositories&mc_cid=1&mc_eid=2&igshid=abc"),
    ).toBe("https://github.com/octocat?tab=repositories");
  });

  it("rejects non-https protocols, credentials, control chars, and URLs over 2048 chars", () => {
    expect(() => safeHttpsUrl("http://example.com/resume.pdf")).toThrow(ValidationError);
    expect(() => safeHttpsUrl("javascript:alert(1)")).toThrow(ValidationError);
    expect(() => safeHttpsUrl("data:text/html,<script>alert(1)</script>")).toThrow(ValidationError);
    expect(() => safeHttpsUrl("https://user:pass@example.com/")).toThrow(ValidationError);
    expect(() => safeHttpsUrl("https://example.com/\tbad")).toThrow(ValidationError);
    expect(() => safeHttpsUrl("")).toThrow(ValidationError);

    const tooLong = `https://example.com/${"a".repeat(MAX_EXTERNAL_URL_LENGTH)}`;
    expect(parseSafeHttpsUrl(tooLong)).toMatchObject({ ok: false, reason: "too_long" });

    expect(safeHttpsUrlSchema.safeParse("http://example.com").success).toBe(false);
    expect(safeHttpsUrlSchema.parse("https://example.com/path?utm_campaign=fall")).toBe(
      "https://example.com/path",
    );
  });
});

describe("PRIV-06 no binary upload routes or upload dependencies", () => {
  const UPLOAD_PACKAGES = new Set([
    "multer",
    "formidable",
    "busboy",
    "connect-busboy",
    "multiparty",
    "uploadthing",
    "@uploadthing/react",
    "@aws-sdk/client-s3",
    "cloudinary",
    "@vercel/blob",
  ]);

  function walkFiles(dir: string): string[] {
    if (!existsSync(dir)) return [];
    const results: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = resolve(dir, entry.name);
      if (entry.isDirectory()) {
        results.push(...walkFiles(full));
      } else {
        results.push(full);
      }
    }
    return results;
  }

  it("has no upload route handlers and no upload library dependencies anywhere in the workspace", () => {
    const apiDir = resolve(REPO_ROOT, "apps/web/src/app/api");
    const apiFiles = walkFiles(apiDir);
    for (const file of apiFiles) {
      expect(file.toLowerCase()).not.toContain("upload");
      const text = readFileSync(file, "utf8");
      expect(text).not.toMatch(/multipart\/form-data|\.formData\s*\(/);
    }

    const pkgPaths = [
      resolve(REPO_ROOT, "package.json"),
      resolve(REPO_ROOT, "apps/web/package.json"),
      resolve(REPO_ROOT, "apps/worker/package.json"),
      resolve(REPO_ROOT, "packages/core/package.json"),
      resolve(REPO_ROOT, "packages/db/package.json"),
      resolve(REPO_ROOT, "packages/config/package.json"),
      resolve(REPO_ROOT, "packages/integrations/package.json"),
    ];
    for (const pkgPath of pkgPaths) {
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      for (const dep of [
        ...Object.keys(pkg.dependencies ?? {}),
        ...Object.keys(pkg.devDependencies ?? {}),
      ]) {
        expect(UPLOAD_PACKAGES.has(dep)).toBe(false);
      }
    }
  });
});
