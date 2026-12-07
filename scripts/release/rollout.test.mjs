import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import test from "node:test";

test("migration entry rejects missing and invalid credentials without disclosing them", () => {
  for (const value of ["", "https://DEMO_SECRET@invalid.example.test/db"]) {
    const result = spawnSync(
      "pnpm",
      ["-F", "@campus-msot/db", "exec", "tsx", "scripts/release-migrate.ts"],
      {
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          NODE_ENV: "production",
          DATABASE_URL_MIGRATOR: value,
        },
        encoding: "utf8",
      },
    );
    assert.notEqual(result.status, 0);
    assert.equal(result.stderr.trim(), "DATABASE_URL_MIGRATOR");
    assert(!result.stdout.includes("DEMO_SECRET"));
  }
});

test("release refuses absent adapters and mutable tags; verify follows only successful rollout", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "campus-release-test-"));
  try {
    const adapter = path.join(dir, "adapter");
    const log = path.join(dir, "calls");
    writeFileSync(
      adapter,
      '#!/bin/sh\nprintf "%s\\n" "$1" >> "$CALLS"\nif [ "$1" = rollout ] && [ "${FAIL_ROLLOUT:-}" = yes ]; then exit 1; fi\n',
      { mode: 0o700 },
    );
    const env = {
      ...process.env,
      RELEASE_ENVIRONMENT: "staging",
      RELEASE_ADAPTER: adapter,
      RELEASE_SHA: "a".repeat(40),
      WEB_IMAGE: "ghcr.io/demo/web@sha256:" + "a".repeat(64),
      WORKER_IMAGE: "ghcr.io/demo/worker@sha256:" + "b".repeat(64),
      CALLS: log,
    };
    const call = (operation, extra = {}) =>
      spawnSync("bash", ["scripts/release/rollout.sh", operation], {
        env: { ...env, ...extra },
        encoding: "utf8",
      });
    assert.notEqual(call("preflight", { RELEASE_ADAPTER: "" }).status, 0);
    assert.notEqual(call("rollout", { WEB_IMAGE: "ghcr.io/demo/web:latest" }).status, 0);
    assert.equal(call("preflight").status, 0);
    assert.equal(call("rollout").status, 0);
    assert.equal(readFileSync(log, "utf8"), "preflight\nrollout\nverify\n");
    writeFileSync(log, "");
    assert.notEqual(call("rollout", { FAIL_ROLLOUT: "yes" }).status, 0);
    assert.equal(readFileSync(log, "utf8"), "rollout\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
