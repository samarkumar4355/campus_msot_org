import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";

const run = promisify(execFile);
const require = createRequire(new URL("../../packages/db/package.json", import.meta.url));
const { Pool } = require("pg");

const quote = (name) => `"${name.replaceAll('"', '""')}"`;
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const output = path.resolve(process.env.DRILL_OUTPUT_DIR ?? ".next/phase25-3-evidence");
const started = Date.now();
const timings = {};
let stage = "preflight";
let container;
let privateDir;
let sourcePool;
let source;
let target;
async function measure(name, callback) {
  stage = name;
  const start = Date.now();
  const result = await callback();
  timings[name] = Date.now() - start;
  return result;
}
async function inventory(client) {
  const { rows: tables } = await client.query(
    "SELECT schemaname, tablename FROM pg_tables WHERE schemaname IN ('public','drizzle','pgboss') ORDER BY 1,2",
  );
  const counts = {};
  for (const { schemaname, tablename } of tables) {
    const { rows } = await client.query(
      `SELECT count(*)::int AS count FROM ${quote(schemaname)}.${quote(tablename)}`,
    );
    counts[`${schemaname}.${tablename}`] = rows[0].count;
  }
  const samples = {};
  for (const table of ["campus", "student", "academic_session", "scoring_config_version"]) {
    const { rows } = await client.query(`SELECT * FROM public.${quote(table)} ORDER BY id LIMIT 5`);
    samples[table] = { rows: rows.length, sha256: digest(rows) };
  }
  return { counts, samples };
}
function completed(child) {
  return new Promise((resolve, reject) => {
    child.once("error", () => reject(new Error("Subprocess could not start")));
    child.once("exit", (code) => (code === 0 ? resolve() : reject(new Error("Subprocess failed"))));
  });
}
async function main() {
  const url = new URL(process.env.DATABASE_URL_MIGRATOR ?? "");
  assert(["postgres:", "postgresql:"].includes(url.protocol));
  assert(
    ["localhost", "127.0.0.1"].includes(url.hostname) &&
      /_(dev|test)$/.test(url.pathname) &&
      !url.search,
  );
  const context = JSON.parse((await run("docker", ["context", "inspect"])).stdout);
  assert(context[0].Endpoints.docker.Host.startsWith("unix://"), "Local Docker context required");
  const sourceContainer = (await run("docker", ["compose", "ps", "-q", "db"])).stdout.trim();
  assert(sourceContainer, "Local Compose database required");
  const inspection = JSON.parse((await run("docker", ["inspect", sourceContainer])).stdout)[0];
  assert(
    inspection.NetworkSettings.Ports["5432/tcp"].some(
      (port) => port.HostPort === (url.port || "5432"),
    ),
  );
  await mkdir(output, { recursive: true, mode: 0o700 });
  privateDir = await mkdtemp(path.join(output, ".restore-private-"));
  const identity = path.join(privateDir, "identity.agekey");
  const recipients = path.join(privateDir, "recipients.txt");
  await run("age-keygen", ["-o", identity]);
  await writeFile(recipients, (await run("age-keygen", ["-y", identity])).stdout, { mode: 0o600 });
  const backupDir = path.join(privateDir, "backups");
  sourcePool = new Pool({ connectionString: url.href, max: 1 });
  source = await sourcePool.connect();
  await source.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const before = await inventory(source);
  assert(before.counts["public.student"] >= 300, "DEMO roster required for drill");
  const { rows } = await source.query("SELECT pg_export_snapshot() AS snapshot");
  const backup = await measure("dumpEncryptMs", async () => {
    const result = await run("bash", ["scripts/backup/pg-dump.sh"], {
      env: {
        ...process.env,
        BACKUP_DIR: backupDir,
        BACKUP_AGE_RECIPIENTS_FILE: recipients,
        BACKUP_PG_CONTAINER: sourceContainer,
        PGUSER: decodeURIComponent(url.username),
        PGDATABASE: url.pathname.slice(1),
        BACKUP_SNAPSHOT: rows[0].snapshot,
      },
    });
    return JSON.parse(result.stdout.trim());
  });
  await source.query("COMMIT");
  source.release();
  source = undefined;
  const encrypted = path.join(backupDir, "daily", backup.daily);
  const password = randomBytes(32).toString("hex");
  const database = "campus_msot_restore_test";
  const name = `campus-restore-${randomUUID().slice(0, 8)}`;
  let port;
  await measure("provisionMs", async () => {
    container = (
      await run(
        "docker",
        [
          "run",
          "-d",
          "--name",
          name,
          "--env",
          "POSTGRES_PASSWORD",
          "--env",
          `POSTGRES_DB=${database}`,
          "--publish",
          "127.0.0.1::5432",
          "--tmpfs",
          "/var/lib/postgresql/data:rw,nosuid",
          "postgres:17-alpine",
        ],
        { env: { ...process.env, POSTGRES_PASSWORD: password } },
      )
    ).stdout.trim();
    for (let attempt = 0; ; attempt++) {
      try {
        await run("docker", ["exec", container, "pg_isready", "-U", "postgres", "-d", database]);
        break;
      } catch {
        if (attempt >= 60) throw new Error("Restore instance unavailable");
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
    const inspect = JSON.parse((await run("docker", ["inspect", container])).stdout)[0];
    port = inspect.NetworkSettings.Ports["5432/tcp"][0].HostPort;
    target = new Pool({
      host: "127.0.0.1",
      port: Number(port),
      user: "postgres",
      password,
      database,
    });
    await target.query(`CREATE ROLE campus_owner LOGIN PASSWORD '${password}'`);
    await target.query(`CREATE ROLE campus_app LOGIN PASSWORD '${password}'`);
    await target.query(`ALTER DATABASE ${quote(database)} OWNER TO campus_owner`);
  });
  await measure("decryptRestoreMs", async () => {
    const decrypt = spawn("age", ["--decrypt", "--identity", identity, encrypted], {
      stdio: ["ignore", "pipe", "ignore"],
    });
    const restore = spawn(
      "docker",
      [
        "exec",
        "-i",
        container,
        "pg_restore",
        "--exit-on-error",
        "--single-transaction",
        "--username=campus_owner",
        `--dbname=${database}`,
      ],
      { stdio: ["pipe", "ignore", "ignore"] },
    );
    await Promise.all([
      completed(decrypt),
      completed(restore),
      pipeline(decrypt.stdout, restore.stdin),
    ]);
  });
  const restored = await inventory(target);
  assert.deepEqual(restored, before, "Restored row counts or sample hashes differ");
  await measure("migrateMs", async () => {
    const targetUrl = `postgres://campus_owner:${password}@127.0.0.1:${port}/${database}`;
    await run("pnpm", ["-F", "@campus-msot/db", "exec", "tsx", "scripts/release-migrate.ts"], {
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        NODE_ENV: "production",
        DATABASE_URL_MIGRATOR: targetUrl,
      },
      timeout: 120_000,
    });
  });
  await measure("verifyMs", async () => {
    assert.deepEqual(await inventory(target), before, "Post-migration inventory differs");
    const app = new Pool({
      host: "127.0.0.1",
      port: Number(port),
      user: "campus_app",
      password,
      database,
    });
    try {
      const { rows: result } = await app.query(
        "SELECT count(*)::int AS students, has_schema_privilege(current_user, 'public', 'CREATE') AS can_create FROM student",
      );
      assert.equal(result[0].students, before.counts["public.student"]);
      assert.equal(result[0].can_create, false);
    } finally {
      await app.end();
    }
    assert.deepEqual(await inventory(sourcePool), before, "Source changed during drill");
  });
  const report = {
    date: new Date().toISOString(),
    status: "passed",
    source: "local disposable dev DB",
    destination: "fresh isolated PostgreSQL 17 container / campus_msot_restore_test",
    tables: Object.keys(before.counts).length,
    ...before,
    backup: {
      bytes: backup.bytes,
      sha256: backup.sha256,
      encrypted: "age",
      plaintextOnDisk: false,
    },
    timingsMs: timings,
    totalMs: Date.now() - started,
    migrations: "applied after restore; inventory unchanged",
    runtimeRole: "campus_app can read; cannot create schema objects",
    sourceUnchanged: true,
    rtoTargetSeconds: 14400,
    rpoTargetSeconds: 900,
    pitrVerified: false,
  };
  await writeFile(path.join(output, "restore-drill.json"), JSON.stringify(report, null, 2) + "\n");
  process.stdout.write(
    `Restore drill passed: ${report.tables} tables, ${before.counts["public.student"]} students, ${report.totalMs} ms\n`,
  );
}
try {
  await main();
} catch {
  process.stderr.write(`Restore drill failed during ${stage}; no promotion performed\n`);
  process.exitCode = 1;
} finally {
  if (source) {
    await source.query("ROLLBACK");
    source.release();
  }
  await sourcePool?.end();
  await target?.end();
  if (container) await run("docker", ["rm", "-f", container]);
  if (privateDir) await rm(privateDir, { recursive: true, force: true });
}
