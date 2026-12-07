import { randomBytes } from "node:crypto";
import { appendFileSync } from "node:fs";

import { eq } from "drizzle-orm";

import { loadServerEnv } from "@campus-msot/config/env";
import { assertLocalDisposableDatabase, closeDb, getDb, schema } from "@campus-msot/db";

import { createAuth } from "../src/auth";

const env = loadServerEnv();
if (!env.DATABASE_URL || !env.BETTER_AUTH_SECRET)
  throw new Error("Local database and auth required");
assertLocalDisposableDatabase(env.DATABASE_URL, { allowed: "dev-or-test" });
const db = getDb(),
  email = "demo.github.owner@students.mirai.test";
try {
  const [existing] = await db
    .select()
    .from(schema.user)
    .where(eq(schema.user.email, email))
    .limit(1);
  if (existing) {
    process.stdout.write(
      "DEMO GitHub owner login already prepared. Read DEMO_GITHUB_LIVE_PASSWORD in local .env.\n",
    );
  } else {
    const password = randomBytes(24).toString("base64url");
    const auth = createAuth({
      db,
      secret: env.BETTER_AUTH_SECRET,
      baseURL: env.APP_BASE_URL,
      nodeEnv: "development",
    });
    await db.transaction(async (tx) => {
      const [campus] = await tx
        .select()
        .from(schema.campus)
        .where(eq(schema.campus.slug, "ghaziabad"))
        .limit(1);
      if (!campus) throw new Error("Run db:seed:dev first");
      const [batch] = await tx
        .select()
        .from(schema.batch)
        .where(eq(schema.batch.campusId, campus.id))
        .limit(1);
      if (!batch) throw new Error("Missing DEMO batch");
      const [user] = await tx
        .insert(schema.user)
        .values({
          name: "DEMO GitHub Owner Verification",
          email,
          emailVerified: true,
          status: "active",
        })
        .returning();
      if (!user) throw new Error("Create DEMO user failed");
      await tx.insert(schema.account).values({
        userId: user.id,
        accountId: user.id,
        providerId: "credential",
        password: await (await auth.$context).password.hash(password),
      });
      const [student] = await tx
        .insert(schema.student)
        .values({
          campusId: campus.id,
          rollNo: "DEMO-GH-LIVE",
          fullName: "DEMO GitHub Owner Verification",
          officialEmail: email,
          status: "active",
          activatedAt: new Date(),
          userId: user.id,
        })
        .returning();
      if (!student) throw new Error("Create DEMO student failed");
      await tx.insert(schema.studentProfile).values({ studentId: student.id });
      await tx.insert(schema.enrolment).values({
        studentId: student.id,
        batchId: batch.id,
        startsOn: "2026-07-01",
        isActive: true,
        reason: "admission",
      });
    });
    appendFileSync(
      new URL("../../../.env", import.meta.url),
      `\n# Local DEMO GitHub live acceptance login (never commit)\nDEMO_GITHUB_LIVE_EMAIL=${email}\nDEMO_GITHUB_LIVE_PASSWORD=${password}\n`,
    );
    process.stdout.write(
      "DEMO GitHub owner login prepared. Read DEMO_GITHUB_LIVE_EMAIL and DEMO_GITHUB_LIVE_PASSWORD in local .env.\n",
    );
  }
} finally {
  await closeDb();
}
