import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";

import { createAuth } from "@campus-msot/core/auth";
import { getViewer, scopeFor } from "@campus-msot/core/authz";
import {
  administrativeLeaderboard,
  rankingsQuery,
  listDirectory,
  listStudentsUnpaginated,
} from "@campus-msot/core/dal";
import { createLogger } from "@campus-msot/core/log";
import {
  assertLocalDisposableDatabase,
  createDb,
  createPool,
  newId,
  schema,
} from "@campus-msot/db";

import type { WriteStream } from "node:fs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
if (existsSync(join(root, ".env"))) process.loadEnvFile(join(root, ".env"));
// k6 is installed natively (`brew install k6`); the version is recorded with the results.
const k6Version = spawnSync("k6", ["version"], { encoding: "utf8" });
if (k6Version.status !== 0) throw new Error("k6 is not installed (brew install k6).");
const k6 = k6Version.stdout.trim();
const label = process.argv.find((arg) => arg.startsWith("--label="))?.slice(8) ?? "current";
if (!/^[a-z0-9-]+$/.test(label)) throw new Error("Invalid result label.");
const out = join(root, "test-results", "performance", label);
await mkdir(out, { recursive: true });
const scratch = await mkdtemp(join(tmpdir(), "campus-perf-"));
const url = process.env.DATABASE_URL;
const secret = process.env.BETTER_AUTH_SECRET;
if (!url || !secret) throw new Error("Local DATABASE_URL and BETTER_AUTH_SECRET are required.");
const target = assertLocalDisposableDatabase(url, { allowed: "dev-or-test" });
const ownerUrl = process.env.DATABASE_URL_MIGRATOR ?? url;
const ownerTarget = assertLocalDisposableDatabase(ownerUrl, { allowed: "dev-or-test" });
if (
  target.host !== ownerTarget.host ||
  target.port !== ownerTarget.port ||
  target.database !== ownerTarget.database
)
  throw new Error("Runtime and owner must target the same disposable database.");
if (!new URL(url).pathname.endsWith("_dev"))
  throw new Error("Performance runner requires the disposable dev DB.");
const baseURL = "http://127.0.0.1:3300";
let server: ChildProcess | undefined;
let serverLog: WriteStream | undefined;
// Synthetic load must never send telemetry to the owner's external Sentry project.
const telemetry = createServer((request: IncomingMessage, response: ServerResponse) => {
  request.resume();
  request.on("end", () => response.end("{}"));
});

async function runCommand(
  cmd: string,
  args: readonly string[],
  destination: string,
): Promise<void> {
  const result = spawnSync(cmd, [...args], {
    cwd: root,
    encoding: "utf8",
    env: process.env,
    maxBuffer: 20 * 1024 * 1024,
  });
  await writeFile(destination, `${result.stdout ?? ""}${result.stderr ?? ""}`);
  if (result.status !== 0) throw new Error(`Command failed; inspect ${destination}`);
}
async function stopServer(): Promise<void> {
  const active = server;
  server = undefined;
  if (active && active.exitCode === null) {
    const stopped = new Promise<void>((resolveStopped) =>
      active.once("exit", () => resolveStopped()),
    );
    active.kill("SIGTERM");
    await stopped;
  }
  serverLog?.end();
}
async function reset(count = 300): Promise<void> {
  for (const [name, args] of [
    ["reset", ["db:reset:local"]],
    ["migrate", ["db:migrate"]],
    ["seed", ["db:seed:dev", `--students=${count}`]],
    ["bootstrap", ["db:seed:prod-bootstrap"]],
  ] as const)
    await runCommand("pnpm", args, join(out, `${count}-${name}.log`));
}
async function fixture(count: number): Promise<{
  hqCookie: string;
  memberCookie: string;
  expectedRows: number;
  hqViewer: Awaited<ReturnType<typeof getViewer>>;
  memberViewer: Awaited<ReturnType<typeof getViewer>>;
}> {
  const pool = createPool(url!, { max: 2 });
  const db = createDb(pool);
  try {
    await db.update(schema.student).set({ status: "active" });
    const students = await db
      .select({ id: schema.student.id })
      .from(schema.student)
      .orderBy(schema.student.officialEmail);
    if (students.length !== count) throw new Error("Unexpected performance dataset size.");
    for (let offset = 0; offset < students.length; offset += 500)
      await db.insert(schema.codingMetricsCurrent).values(
        students.slice(offset, offset + 500).map((student, index) => ({
          studentId: student.id,
          platform: "codeforces" as const,
          rating: 1000 + offset + index,
          maxRating: 1200 + offset + index,
          solvedTotal: 100 + index,
          source: "manual" as const,
          asOf: new Date(),
        })),
      );
    const auth = createAuth({
      db,
      secret: secret!,
      baseURL,
      nodeEnv: "production",
      logger: createLogger({ name: "perf-auth", level: "silent" }),
    });
    const context = await auth.$context;
    const users = [];
    for (const kind of ["hq", "member"] as const) {
      const id = newId();
      const email = `demo.perf.${kind}@staff.mirai.test`;
      const password = "DEMO-perf-passphrase-2026";
      await db
        .insert(schema.user)
        .values({ id, email, name: `DEMO performance ${kind}`, emailVerified: true });
      await db.insert(schema.account).values({
        userId: id,
        accountId: id,
        providerId: "credential",
        password: await context.password.hash(password),
      });
      const response = await auth.handler(
        new Request(`${baseURL}/api/auth/sign-in/email`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: baseURL },
          body: JSON.stringify({ email, password }),
        }),
      );
      if (response.status !== 200) throw new Error("Performance sign-in failed.");
      const cookie = response.headers
        .getSetCookie()
        .map((value) => value.split(";")[0]!)
        .filter((value) => value.includes("session_token="))
        .join("; ");
      if (!cookie) throw new Error("Missing performance session cookie.");
      if (kind === "hq") {
        await db.insert(schema.roleAssignment).values({ userId: id, role: "super_admin" });
        await db.update(schema.user).set({ twoFactorEnabled: true }).where(eq(schema.user.id, id));
      } else {
        const student = students[0]!;
        await db.insert(schema.externalAccount).values({
          studentId: student.id,
          platform: "leetcode",
          handle: "demo-performance",
          handleNormalized: "demo-performance",
          profileUrl: "https://leetcode.com/u/demo-performance/",
        });
        await db
          .update(schema.student)
          .set({ userId: id })
          .where(eq(schema.student.id, student.id));
        await db
          .update(schema.studentProfile)
          .set({
            bio: "DEMO performance profile",
            skills: ["TypeScript"],
            githubUrl: "https://github.com/demo-performance",
            linkedinUrl: "https://linkedin.com/in/demo-performance",
            resumeUrl: "https://example.test/resume",
            profileCompletedAt: new Date(),
          })
          .where(eq(schema.studentProfile.studentId, student.id));
      }
      const viewer = await getViewer({ auth, headers: new Headers({ cookie }), db });
      users.push({ cookie, viewer });
    }

    return {
      hqCookie: users[0]!.cookie,
      memberCookie: users[1]!.cookie,
      expectedRows: count,
      hqViewer: users[0]!.viewer,
      memberViewer: users[1]!.viewer,
    };
  } finally {
    await pool.end();
  }
}

async function explain(f: Awaited<ReturnType<typeof fixture>>, count: number): Promise<void> {
  const pool = createPool(url!, { max: 2 });
  const captured: { query: string; params: unknown[] }[] = [];
  const db = drizzle(pool, {
    schema,
    logger: {
      logQuery(query: string, params: unknown[]): void {
        captured.push({ query, params });
      },
    },
  });
  try {
    if (!f.hqViewer.authenticated || !f.memberViewer.authenticated)
      throw new Error("Performance fixtures must authenticate.");
    const hq = await scopeFor(f.hqViewer, "leaderboards", "read", { db });
    const member = await scopeFor(f.memberViewer, "directory", "read", {
      db,
      studentContext: true,
    });
    captured.length = 0;
    if (count === 1000) {
      await administrativeLeaderboard(hq, "codeforces", rankingsQuery("codeforces", {}), db);
      await listDirectory(member, { q: "TypeScript" }, db);
    } else {
      const students = await scopeFor(f.hqViewer, "students", "read", { db });
      await listStudentsUnpaginated(students, undefined, db);
    }
    const plans = [];
    for (const query of captured.filter((item) =>
      /(?:WITH scoped|FROM "student"|from "student")/.test(item.query),
    )) {
      const result = await pool.query<Record<string, unknown>>(
        `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${query.query}`,
        query.params,
      );
      plans.push({
        sql: query.query,
        parameterTypes: query.params.map((value) => typeof value),
        plan: result.rows,
      });
    }
    await writeFile(join(out, `explain-${count}.json`), JSON.stringify(plans, null, 2));
    if (count === 10000) {
      const exportQuery = captured.find((item) =>
        item.query.includes('order by "student"."roll_no"'),
      );
      if (!exportQuery) throw new Error("Missing export SQL for index experiment.");
      const owner = createPool(ownerUrl, { max: 1 });
      const connection = await owner.connect();
      const candidate =
        "CREATE INDEX perf_student_roll_candidate ON public.student (roll_no, id) WHERE status IN ('active', 'invited')";
      try {
        await connection.query("BEGIN");
        const measurements: { candidate: boolean; plans: Record<string, unknown>[] }[] = [];
        for (const indexed of [false, true]) {
          if (indexed) await connection.query(candidate);
          for (let iteration = 0; iteration < 3; iteration++) {
            const result = await connection.query<Record<string, unknown>>(
              `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${exportQuery.query}`,
              exportQuery.params,
            );
            measurements.push({ candidate: indexed, plans: result.rows });
          }
        }
        await writeFile(
          join(out, "index-experiment.json"),
          JSON.stringify(
            {
              candidate,
              measurements,
              disposition:
                "Candidate is always rolled back. Review plans before adding any permanent migration.",
            },
            null,
            2,
          ),
        );
      } finally {
        await connection.query("ROLLBACK");
        connection.release();
        await owner.end();
      }
      const state = await pool.query<{ candidate: string | null }>(
        "SELECT to_regclass('public.perf_student_roll_candidate')::text AS candidate",
      );
      if (state.rows[0]?.candidate !== null) throw new Error("Index experiment did not roll back.");
    }
  } finally {
    await pool.end();
  }
}

const summaries: { workload: string; count: number; passed: boolean; file: string }[] = [];
try {
  await runCommand("pnpm", ["-F", "web", "build"], join(out, "build.log"));
  await new Promise<void>((resolveListening, reject) => {
    telemetry.once("error", reject);
    telemetry.listen(0, "127.0.0.1", () => {
      telemetry.off("error", reject);
      resolveListening();
    });
  });
  const telemetryAddress = telemetry.address();
  if (!telemetryAddress || typeof telemetryAddress === "string")
    throw new Error("Local performance telemetry collector did not bind.");
  for (const count of [1000, 10000]) {
    await reset(count);
    const f = await fixture(count);
    const ownerPool = createPool(ownerUrl, { max: 1 });
    try {
      await ownerPool.query("ANALYZE");
    } finally {
      await ownerPool.end();
    }
    await explain(f, count);
    const { createWriteStream } = await import("node:fs");
    serverLog = createWriteStream(join(out, `server-${count}.log`));
    const launcher = join(root, "apps/web/.next/standalone/apps/web/start-production.mjs");
    server = spawn(process.execPath, [launcher, "--hostname", "127.0.0.1", "--port", "3300"], {
      cwd: join(root, "apps/web"),
      env: {
        ...process.env,
        NODE_ENV: "production",
        APP_BASE_URL: baseURL,
        MAIL_FROM: "DEMO performance <no-reply@mirai.test>",
        SMTP_HOST: "localhost",
        SMTP_PORT: "1025",
        SMTP_USER: "DEMO",
        SMTP_PASSWORD: "DEMO-performance-only",
        GITHUB_OAUTH_CLIENT_ID: "DEMO-performance-only",
        GITHUB_OAUTH_CLIENT_SECRET: "DEMO-performance-only",
        GITHUB_SYNC_TOKEN: "DEMO-performance-only",
        SENTRY_DSN: `http://public@127.0.0.1:${telemetryAddress.port}/1`,
        SENTRY_RELEASE: "DEMO-performance",
        SENTRY_ENVIRONMENT: "test",
        ENABLE_DEV_ROUTES: "false",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    server.stdout?.pipe(serverLog);
    server.stderr?.pipe(serverLog);
    let ready = false;
    for (let attempt = 0; attempt < 120; attempt++) {
      if (server.exitCode !== null) break;
      try {
        if ((await fetch(`${baseURL}/api/health`)).ok) {
          ready = true;
          break;
        }
      } catch {
        /* Server startup is bounded by this retry loop. */
      }
      await new Promise((resolveWait) => setTimeout(resolveWait, 250));
    }
    if (!ready) throw new Error("Performance server failed to start.");
    const contextPath = join(scratch, "context.json");
    await writeFile(
      contextPath,
      JSON.stringify({
        baseURL,
        hqCookie: f.hqCookie,
        memberCookie: f.memberCookie,
        expectedRows: count,
      }),
      { mode: 0o600 },
    );
    for (const workload of count === 1000 ? ["leaderboard", "directory"] : ["csv"]) {
      const path =
        workload === "leaderboard"
          ? "/hq/rankings/codeforces"
          : workload === "directory"
            ? "/app/students?q=TypeScript"
            : "/api/v1/exports/students.csv";
      for (let warm = 0; warm < 5; warm++) {
        const response = await fetch(`${baseURL}${path}`, {
          headers: { cookie: workload === "directory" ? f.memberCookie : f.hqCookie },
          redirect: "manual",
        });
        if (!response.ok) throw new Error(`Warmup failed: ${workload} (${response.status})`);
        await response.arrayBuffer();
      }
      const result = spawnSync(
        "k6",
        [
          "run",
          "--no-usage-report",
          "--summary-export",
          join(scratch, `${workload}.json`),
          join(root, "perf/k6/load.ts"),
        ],
        {
          encoding: "utf8",
          maxBuffer: 10 * 1024 * 1024,
          // Only what k6 needs: no database URLs or secrets.
          env: {
            PATH: process.env.PATH ?? "",
            HOME: process.env.HOME ?? "",
            WORKLOAD: workload,
            CONTEXT_FILE: contextPath,
            K6_NO_USAGE_REPORT: "true",
          },
        },
      );
      await writeFile(join(out, `${workload}.log`), `${result.stdout ?? ""}${result.stderr ?? ""}`);
      const file = join(out, `${workload}.json`);
      await writeFile(file, await readFile(join(scratch, `${workload}.json`)));
      summaries.push({ workload, count, passed: result.status === 0, file: `${workload}.json` });
    }
    await stopServer();
  }
} finally {
  await stopServer();
  if (telemetry.listening) {
    telemetry.closeAllConnections();
    await new Promise<void>((resolveClosed, reject) =>
      telemetry.close((error) => (error ? reject(error) : resolveClosed())),
    );
  }
  await rm(scratch, { recursive: true, force: true });
  await reset();
}
await writeFile(
  join(out, "results.json"),
  JSON.stringify(
    {
      k6,
      summaries,
      metric:
        "Full HTTP response duration, including local network and body completion; conservative upper bound on server time.",
    },
    null,
    2,
  ),
);
if (summaries.some((item) => !item.passed))
  throw new Error(`Performance targets failed; inspect ${out}`);
process.stdout.write(`Performance workloads passed; results: ${out}\n`);
