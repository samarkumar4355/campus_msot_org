import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { PgBoss, TestClock } from "pg-boss";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { scopeFor } from "@campus-msot/core/authz";
import { seedAuthzFixtures, withAuthzRollback } from "@campus-msot/core/authz/testing";
import {
  enqueue,
  importActivationJob,
  registerJob,
  retryFailedJob,
  retryJobSchema,
  startJobWorker,
  transactionQueue,
  type EmailJobData,
  type JobDefinition,
} from "@campus-msot/core/jobs";
import { createLogger } from "@campus-msot/core/log";
import { JOBS_SCHEMA, JOB_QUEUES, schema } from "@campus-msot/db";
import { makeCampus, makeStudent, makeUser } from "@campus-msot/db/test-fixtures";
import { testDatabaseUrls, testDb, withRollback } from "@campus-msot/db/test-harness";

const logger = createLogger({ name: "jobs-test", level: "silent" });
const payloadSchema = z.strictObject({ key: z.string() });
type Payload = z.output<typeof payloadSchema>;

describe("pg-boss worker (Prompt 11.2)", () => {
  it("allows HQ to rerun every registered queue and rejects unknown queue names", () =>
    withAuthzRollback(async (tx) => {
      expect(
        retryJobSchema.safeParse({ queue: "unregistered.queue", jobId: randomUUID() }).success,
      ).toBe(false);
      const fixtures = await seedAuthzFixtures(tx);
      const scope = await scopeFor(fixtures.fixtures.sa.viewer, "integrations", "write", {
        db: tx,
      });
      for (const queue of JOB_QUEUES) {
        const boss = transactionQueue(tx);
        const id = await boss.send(
          queue,
          { kind: "audit-retry" },
          { retryLimit: 0, startAfter: 3600 },
        );
        if (!id) throw new Error("Could not create failed test job");
        await boss.fail(queue, id, { message: "job_failed" });
        expect(await retryFailedJob(scope, { queue, jobId: id }, tx)).toEqual({ queue, jobId: id });
        expect((await boss.findJobs(queue, { id }))[0]?.state).toBe("retry");
      }
    }));
  it("aborts active integration I/O before draining on worker shutdown", async () => {
    const name = `test.abort.${randomUUID()}`;
    const db = testDb();
    let started = false;
    let aborted = false;
    const definition: JobDefinition<Payload> = {
      name,
      schema: payloadSchema,
      singletonKey: (data) => data.key,
      handler: async (_data, context) => {
        started = true;
        await new Promise<void>((resolve) =>
          context.signal?.addEventListener(
            "abort",
            () => {
              aborted = true;
              resolve();
            },
            { once: true },
          ),
        );
        return { cancelled: true };
      },
    };
    const worker = await startJobWorker({
      connectionString: testDatabaseUrls().runtime,
      db,
      logger,
      register: (boss) => registerJob(boss, definition, { db, logger }),
    });
    try {
      await worker.boss.send(name, { key: "abort" });
      await expect.poll(() => started).toBe(true);
      await worker.stop();
      expect(aborted).toBe(true);
    } finally {
      await worker.stop();
      await transactionQueue(db).deleteQueue(name);
      await db.delete(schema.workerHeartbeat).where(eq(schema.workerHeartbeat.id, worker.id));
    }
  });
  it("refuses a conflicting manual re-run without aborting the caller transaction", () =>
    withAuthzRollback(async (tx) => {
      const fixtures = await seedAuthzFixtures(tx);
      const scope = await scopeFor(fixtures.fixtures.sa.viewer, "integrations", "write", {
        db: tx,
      });
      const data: EmailJobData = {
        rowId: randomUUID(),
        importJobId: randomUUID(),
        campusId: randomUUID(),
      };
      const boss = transactionQueue(tx);
      const jobId = await boss.send("email.send", data, {
        singletonKey: `import-activation:${data.rowId}`,
        retryLimit: 0,
      });
      if (!jobId) throw new Error("Could not create the re-run fixture.");
      await boss.fail("email.send", jobId, { message: "email_delivery_failed" });
      expect(await enqueue(tx, "email.send", data)).toBeTruthy();
      await expect(retryFailedJob(scope, { queue: "email.send", jobId }, tx)).rejects.toThrow(
        /same key is already queued/,
      );
      expect((await boss.findJobs("email.send", { id: jobId }))[0]?.state).toBe("failed");
    }));
  it("runs as the DML role, deduplicates queued/active jobs across clients, and records graceful shutdown", async () => {
    const name = `test.worker.${randomUUID()}`;
    const db = testDb();
    const marker = randomUUID();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const definition: JobDefinition<Payload> = {
      name,
      schema: payloadSchema,
      singletonKey: (data) => data.key,
      handler: async () => {
        await gate;
        await db
          .insert(schema.workerHeartbeat)
          .values({ id: marker, startedAt: new Date(), lastSeenAt: new Date() });
        return { executed: true };
      },
    };
    const worker = await startJobWorker({
      connectionString: testDatabaseUrls().runtime,
      db,
      logger,
      register: (boss) => registerJob(boss, definition, { db, logger }),
    });
    try {
      const id = await worker.boss.send(name, { key: marker }, { singletonKey: marker });
      expect(id).toBeTruthy();
      expect(
        await transactionQueue(db).send(name, { key: marker }, { singletonKey: marker }),
      ).toBeNull();
      await expect
        .poll(async () => (await worker.boss.findJobs(name, { id: id! }))[0]?.state, {
          timeout: 8000,
        })
        .toBe("active");
      expect(
        await transactionQueue(db).send(name, { key: marker }, { singletonKey: marker }),
      ).toBeNull();
      release();
      expect(
        await worker.boss.send(name, { key: "other" }, { singletonKey: "other", startAfter: 3600 }),
      ).toBeTruthy();
      await expect
        .poll(async () => (await worker.boss.findJobs(name, { id: id! }))[0]?.state, {
          timeout: 8000,
        })
        .toBe("completed");
      expect(
        await db.select().from(schema.workerHeartbeat).where(eq(schema.workerHeartbeat.id, marker)),
      ).toHaveLength(1);
      expect(
        (
          await db
            .select()
            .from(schema.workerHeartbeat)
            .where(eq(schema.workerHeartbeat.id, worker.id))
        )[0]?.stoppedAt,
      ).toBeNull();
    } finally {
      release();
      await worker.boss.offWork(name, { wait: true });
      await worker.boss.deleteQueue(name);
      await worker.stop();
      const [heartbeat] = await db
        .select()
        .from(schema.workerHeartbeat)
        .where(eq(schema.workerHeartbeat.id, worker.id));
      expect(heartbeat?.stoppedAt).toBeInstanceOf(Date);
      await db.delete(schema.workerHeartbeat).where(eq(schema.workerHeartbeat.id, worker.id));
      await db.delete(schema.workerHeartbeat).where(eq(schema.workerHeartbeat.id, marker));
    }
  });

  it("applies real exponential retries, stops after five attempts, sanitizes errors and stores IST schedules", async () => {
    const name = `test.retry.${randomUUID()}`;
    const clock = new TestClock();
    const boss = new PgBoss({
      connectionString: testDatabaseUrls().migrator,
      schema: JOBS_SCHEMA,
      migrate: false,
      supervise: false,
      schedule: false,
      clock,
      __test__enableSpies: true,
    });
    boss.on("error", () => undefined);
    let attempts = 0;
    let finalFailures = 0;
    const definition: JobDefinition<Payload> = {
      name,
      schema: payloadSchema,
      singletonKey: (data) => data.key,
      schedule: { cron: "0 0 * * *", data: { key: "daily" } },
      handler: () => {
        attempts++;
        return Promise.reject(new Error("DEMO credential must never persist"));
      },
      onFinalFailure: () => {
        finalFailures++;
        return Promise.resolve();
      },
    };
    await boss.start();
    try {
      await registerJob(boss, definition, { db: testDb(), logger });
      expect((await boss.getSchedule(name))?.timezone).toBe("Asia/Kolkata");
      const id = await boss.send(name, { key: "retry" }, { singletonKey: "retry" });
      if (!id) throw new Error("Retry fixture was not enqueued.");
      for (let attempt = 0; attempt < 5; attempt++) {
        boss.getSpy(name).clear();
        await clock.tick(2000);
        await expect
          .poll(async () => (await boss.findJobs(name, { id }))[0]?.retryCount)
          .toBe(attempt);
        await expect
          .poll(async () => (await boss.findJobs(name, { id }))[0]?.state)
          .toBe(attempt === 4 ? "failed" : "retry");
        const [job] = await boss.findJobs(name, { id });
        expect(job).toMatchObject({
          retryCount: attempt,
          retryLimit: 4,
          retryDelay: 30,
          retryBackoff: true,
          retryDelayMax: 1800,
        });
        expect(JSON.stringify(job?.output)).not.toContain("DEMO credential");
        if (attempt < 4 && job) {
          const delay = job.startAfter.getTime() - clock.now();
          expect(delay).toBeGreaterThanOrEqual(30_000 * 2 ** attempt - 2000);
          expect(delay).toBeLessThanOrEqual(60_000 * 2 ** attempt + 2000);
          await clock.setTime(job.startAfter.getTime() + 1);
        }
      }
      expect(attempts).toBe(5);
      expect(finalFailures).toBe(1);
    } finally {
      await boss.offWork(name, { wait: true });
      await boss.deleteQueue(name);
      await boss.stop();
    }
  });

  it("rolls an enqueue back with its caller's transaction", async () => {
    const data: EmailJobData = {
      importJobId: randomUUID(),
      campusId: randomUUID(),
      rowId: randomUUID(),
    };
    const id = await withRollback(async (tx) => {
      const first = await enqueue(tx, "email.send", data);
      expect(first).toBeTruthy();
      expect(await enqueue(tx, "email.send", data)).toBeNull();
      return first;
    });
    expect(
      (await testDb().execute(sql`SELECT id FROM pgboss.job WHERE id = ${id}`)).rows,
    ).toHaveLength(0);
  });

  it("delivers an enqueued activation through Mailpit, records its token/outcome and skips a duplicate delivery", async () => {
    const db = testDb();
    const tag = randomUUID();
    const domain = `worker-${tag}.mirai.test`;
    const email = `demo@${domain}`;
    const fixture = await db.transaction(async (tx) => {
      const campus = await makeCampus(tx);
      const user = await makeUser(tx);
      const student = await makeStudent(tx, campus.id, { status: "invited", officialEmail: email });
      await tx.insert(schema.allowedEmailDomain).values({ domain, kind: "student", active: true });
      const [job] = await tx
        .insert(schema.importJob)
        .values({
          kind: "students",
          campusId: campus.id,
          createdBy: user.id,
          fileName: "DEMO-worker.csv",
          fileSha256: "a".repeat(64),
          status: "applied",
          expiresAt: new Date(Date.now() + 86400_000),
          retainUntil: new Date(Date.now() + 30 * 86400_000),
        })
        .returning();
      if (!job) throw new Error("Could not create import fixture.");
      const [row] = await tx
        .insert(schema.importJobRow)
        .values({
          jobId: job.id,
          rowNo: 1,
          action: "create",
          targetStudentId: student.id,
          activationOutcome: "queued",
        })
        .returning();
      if (!row) throw new Error("Could not create import row fixture.");
      const data: EmailJobData = { importJobId: job.id, rowId: row.id, campusId: campus.id };
      const queuedId = await enqueue(tx, "email.send", data);
      return { campus, user, student, job, row, data, queuedId };
    });
    const worker = await startJobWorker({
      connectionString: testDatabaseUrls().runtime,
      db,
      logger,
      register: (boss) => registerJob(boss, importActivationJob, { db, logger }),
    });
    const mailpit = `http://127.0.0.1:${process.env.MAILPIT_UI_PORT ?? "8025"}`;
    let transferredCampusId: string | undefined;
    const messages = async (): Promise<{ ID: string }[]> => {
      const response = await fetch(
        `${mailpit}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`,
      );
      if (!response.ok) throw new Error("Mailpit search failed.");
      const result: unknown = await response.json();
      return (
        z.object({ messages: z.array(z.object({ ID: z.string() })).nullable() }).parse(result)
          .messages ?? []
      );
    };
    try {
      await expect
        .poll(
          async () =>
            (
              await db
                .select()
                .from(schema.importJobRow)
                .where(eq(schema.importJobRow.id, fixture.row.id))
            )[0]?.activationOutcome,
          { timeout: 10000 },
        )
        .toBe("sent");
      const tokens = await db
        .select()
        .from(schema.activationToken)
        .where(eq(schema.activationToken.studentId, fixture.student.id));
      expect(tokens).toHaveLength(1);
      expect(tokens[0]?.usedAt).toBeNull();
      expect(await messages()).toHaveLength(1);
      const [message] = await messages();
      const response = await fetch(`${mailpit}/api/v1/message/${message!.ID}`);
      const body: unknown = await response.json();
      expect(z.object({ Text: z.string() }).parse(body).Text).toContain("/activate/verify?token=");
      await expect
        .poll(
          async () =>
            (await worker.boss.findJobs("email.send", { id: fixture.queuedId! }))[0]?.state,
        )
        .toBe("completed");
      const duplicate = await enqueue(db, "email.send", fixture.data);
      expect(duplicate).toBeTruthy();
      await expect
        .poll(
          async () => (await worker.boss.findJobs("email.send", { id: duplicate! }))[0]?.state,
          { timeout: 8000 },
        )
        .toBe("completed");
      expect(
        (await worker.boss.findJobs("email.send", { id: duplicate! }))[0]?.output,
      ).toMatchObject({ outcome: "already_sent" });
      expect(await messages()).toHaveLength(1);
      const otherCampus = await makeCampus(db);
      transferredCampusId = otherCampus.id;
      await db
        .update(schema.student)
        .set({ campusId: otherCampus.id })
        .where(eq(schema.student.id, fixture.student.id));
      await db
        .update(schema.importJobRow)
        .set({ activationOutcome: "queued" })
        .where(eq(schema.importJobRow.id, fixture.row.id));
      const afterTransfer = await enqueue(db, "email.send", fixture.data);
      expect(afterTransfer).toBeTruthy();
      await expect
        .poll(
          async () => (await worker.boss.findJobs("email.send", { id: afterTransfer! }))[0]?.state,
          { timeout: 8000 },
        )
        .toBe("completed");
      expect(
        (
          await db
            .select()
            .from(schema.importJobRow)
            .where(eq(schema.importJobRow.id, fixture.row.id))
        )[0]?.activationOutcome,
      ).toBe("skipped");
      expect(await messages()).toHaveLength(1);
    } finally {
      await worker.stop();
      await db.execute(
        sql`DELETE FROM pgboss.job WHERE name = 'email.send' AND data->>'importJobId' = ${fixture.job.id}`,
      );
      await db.delete(schema.importJob).where(eq(schema.importJob.id, fixture.job.id));
      await db
        .delete(schema.activationToken)
        .where(eq(schema.activationToken.studentId, fixture.student.id));
      await db.delete(schema.student).where(eq(schema.student.id, fixture.student.id));
      await db.delete(schema.user).where(eq(schema.user.id, fixture.user.id));
      await db.delete(schema.campus).where(eq(schema.campus.id, fixture.campus.id));
      if (transferredCampusId)
        await db.delete(schema.campus).where(eq(schema.campus.id, transferredCampusId));
      await db
        .delete(schema.allowedEmailDomain)
        .where(eq(schema.allowedEmailDomain.domain, domain));
      await db.delete(schema.workerHeartbeat).where(eq(schema.workerHeartbeat.id, worker.id));
    }
  });
});
