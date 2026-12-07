import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  realpathSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import test from "node:test";

const script = path.resolve("scripts/backup/pg-dump.sh");
function setup() {
  const dir = mkdtempSync(path.join(realpathSync(os.tmpdir()), "campus-backup-test-"));
  const identity = path.join(dir, "identity");
  execFileSync("age-keygen", ["-o", identity], { stdio: "ignore" });
  const recipients = path.join(dir, "recipients");
  writeFileSync(recipients, execFileSync("age-keygen", ["-y", identity]));
  mkdirSync(path.join(dir, "bin"));
  writeFileSync(
    path.join(dir, "bin", "pg_dump"),
    '#!/bin/sh\nprintf "DEMO backup payload"\nif [ "${FAIL_DUMP:-}" = yes ]; then printf "DEMO-secret-error" >&2; exit 1; fi\n',
    { mode: 0o700 },
  );
  const service = path.join(dir, "service");
  writeFileSync(service, "[demo]\n", { mode: 0o600 });
  const env = {
    ...process.env,
    PATH: path.join(dir, "bin") + path.delimiter + process.env.PATH,
    BACKUP_DIR: path.join(dir, "storage"),
    BACKUP_AGE_RECIPIENTS_FILE: recipients,
    PGSERVICE: "demo",
    PGSERVICEFILE: service,
    BACKUP_PG_CONTAINER: "",
  };
  const backup = (extra) =>
    spawnSync("bash", [script], { env: { ...env, ...extra }, encoding: "utf8" });
  return { dir, identity, env, backup, clean: () => rmSync(dir, { recursive: true, force: true }) };
}

test("encrypts the actual stream, keeps the first monthly copy and bounds retention", () => {
  const fixture = setup();
  try {
    const first = fixture.backup();
    assert.equal(first.status, 0, first.stderr);
    const result = JSON.parse(first.stdout);
    const daily = path.join(fixture.env.BACKUP_DIR, "daily", result.daily);
    assert(!readFileSync(daily).includes("DEMO backup payload"));
    assert.equal(
      execFileSync("age", ["-d", "-i", fixture.identity, daily], { encoding: "utf8" }),
      "DEMO backup payload",
    );
    const monthly = path.join(
      fixture.env.BACKUP_DIR,
      "monthly",
      result.daily.slice(0, 7) + ".dump.age",
    );
    const originalMonthly = readFileSync(monthly);
    const today = new Date();
    for (let index = 1; index <= 35; index++) {
      const date = new Date(today);
      date.setUTCDate(date.getUTCDate() - index);
      writeFileSync(
        path.join(fixture.env.BACKUP_DIR, "daily", date.toISOString().slice(0, 10) + ".dump.age"),
        originalMonthly,
      );
    }
    for (let index = 1; index <= 14; index++) {
      const date = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - index, 1));
      writeFileSync(
        path.join(fixture.env.BACKUP_DIR, "monthly", date.toISOString().slice(0, 7) + ".dump.age"),
        originalMonthly,
      );
    }
    assert.equal(fixture.backup().status, 0);
    assert.equal(readdirSync(path.dirname(daily)).length, 30);
    assert.equal(readdirSync(path.dirname(monthly)).length, 12);
    assert.deepEqual(readFileSync(monthly), originalMonthly);
    const corrupt = readFileSync(daily);
    corrupt[corrupt.length - 1] ^= 1;
    const tampered = path.join(fixture.dir, "tampered.age");
    writeFileSync(tampered, corrupt);
    assert.notEqual(spawnSync("age", ["-d", "-i", fixture.identity, tampered]).status, 0);
  } finally {
    fixture.clean();
  }
});

test("failed dump or encryption never replaces the last good copy or leaks stderr", () => {
  const fixture = setup();
  try {
    const first = fixture.backup();
    assert.equal(first.status, 0);
    const file = path.join(fixture.env.BACKUP_DIR, "daily", JSON.parse(first.stdout).daily);
    const original = readFileSync(file);
    const failed = fixture.backup({ FAIL_DUMP: "yes" });
    assert.notEqual(failed.status, 0);
    assert(!failed.stderr.includes("DEMO-secret-error"));
    assert.deepEqual(readFileSync(file), original);
    writeFileSync(fixture.env.BACKUP_AGE_RECIPIENTS_FILE, "invalid-recipient\n");
    assert.notEqual(fixture.backup().status, 0);
    assert.deepEqual(readFileSync(file), original);
  } finally {
    fixture.clean();
  }
});

test("refuses unrelated directories and overlapping runs", () => {
  const fixture = setup();
  try {
    mkdirSync(fixture.env.BACKUP_DIR);
    writeFileSync(path.join(fixture.env.BACKUP_DIR, "unrelated"), "keep");
    assert.notEqual(fixture.backup().status, 0);
    assert.equal(readFileSync(path.join(fixture.env.BACKUP_DIR, "unrelated"), "utf8"), "keep");
    rmSync(fixture.env.BACKUP_DIR, { recursive: true });
    assert.equal(fixture.backup().status, 0);
    mkdirSync(path.join(fixture.env.BACKUP_DIR, ".lock"));
    assert.notEqual(fixture.backup().status, 0);
  } finally {
    fixture.clean();
  }
});

test("restore drill rejects nonlocal, nondisposable and redirected source URLs before connecting", () => {
  for (const url of [
    "postgres://DEMO_SECRET@database.example.test/campus_dev",
    "postgres://DEMO_SECRET@localhost/campus_production",
    "postgres://DEMO_SECRET@localhost/campus_dev?host=database.example.test",
    "https://DEMO_SECRET@localhost/campus_dev",
  ]) {
    const result = spawnSync(process.execPath, ["scripts/backup/restore-drill.mjs"], {
      env: { ...process.env, DATABASE_URL_MIGRATOR: url },
      encoding: "utf8",
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /failed during preflight/);
    assert(!result.stderr.includes("DEMO_SECRET"));
    assert.equal(result.stdout, "");
  }
});
