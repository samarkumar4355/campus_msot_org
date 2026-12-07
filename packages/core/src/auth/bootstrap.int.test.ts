/**
 * Integration tests for Prompt 4.4: bootstrap CLI, set_password token lifecycle, and DB session
 * re-authentication timestamps.
 */
import { execFile } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { promisify } from "node:util";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema } from "@campus-msot/db";
import { makeUser } from "@campus-msot/db/test-fixtures";
import { testDb, testOwnerPool, withRollback } from "@campus-msot/db/test-harness";

import { createLogger } from "../log";
import {
  BootstrapError,
  bootstrapSuperAdmin,
  completeSetPasswordToken,
  hashOneTimeToken,
  InvalidSetPasswordTokenError,
  isSetPasswordTokenValid,
} from "./bootstrap";
import { isFreshAuth, recordSessionReauth } from "./fresh-auth";
import { createAuth } from "./instance";

const execFileAsync = promisify(execFile);
const BASE_URL = "http://localhost:3000";
const SECRET = randomBytes(32).toString("base64");
const silent = createLogger({ name: "bootstrap-test", level: "silent" });

describe("bootstrapSuperAdmin and set_password lifecycle", () => {
  it("creates user (no password), super_admin grant, audit row, and single-use hashed token", () =>
    withRollback(async (db) => {
      const auth = createAuth({
        db,
        secret: SECRET,
        baseURL: BASE_URL,
        nodeEnv: "development",
        logger: silent,
      });
      const email = `hq.bootstrap.${randomUUID().slice(0, 8)}@staff.mirai.test`;
      const now = new Date("2026-11-27T10:00:00.000Z");

      const result = await bootstrapSuperAdmin(db, {
        email,
        name: "HQ Bootstrap",
        baseURL: BASE_URL,
        now,
      });

      const url = new URL(result.setPasswordUrl);
      expect(url.pathname).toBe("/set-password");
      const rawToken = url.searchParams.get("token")!;
      expect(rawToken.length).toBeGreaterThan(20);

      // No password/account yet.
      const accountsBefore = await db
        .select()
        .from(schema.account)
        .where(eq(schema.account.userId, result.userId));
      expect(accountsBefore).toEqual([]);

      // Role grant created.
      const grants = await db
        .select()
        .from(schema.roleAssignment)
        .where(eq(schema.roleAssignment.userId, result.userId));
      expect(grants).toHaveLength(1);
      expect(grants[0]).toMatchObject({
        role: "super_admin",
        campusId: null,
        title: null,
        grantedBy: null,
        revokedAt: null,
      });

      // Audit row created with actor system:bootstrap and no token stored.
      const [auditRow] = await db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.id, result.auditId));
      expect(auditRow).toMatchObject({
        actorUserId: null,
        actorRoles: ["system:bootstrap"],
        action: "role.assign",
        entityType: "role_assignment",
        entityId: result.grantId,
      });
      expect(JSON.stringify(auditRow)).not.toContain(rawToken);

      // Activation token stored hashed with 30-min expiry and purpose set_password.
      const [tokenRow] = await db
        .select()
        .from(schema.activationToken)
        .where(eq(schema.activationToken.userId, result.userId));
      expect(tokenRow).toBeDefined();
      expect(tokenRow!.purpose).toBe("set_password");
      expect(tokenRow!.tokenHash).toBe(hashOneTimeToken(rawToken));
      expect(tokenRow!.tokenHash).not.toBe(rawToken);
      expect(tokenRow!.expiresAt.getTime() - now.getTime()).toBe(30 * 60_000);
      expect(tokenRow!.usedAt).toBeNull();

      // Duplicate bootstrap is refused.
      await expect(bootstrapSuperAdmin(db, { email, baseURL: BASE_URL, now })).rejects.toThrow(
        BootstrapError,
      );

      // Token is valid before use; invalid after expiry.
      await expect(isSetPasswordTokenValid(db, rawToken, now)).resolves.toBe(true);
      await expect(
        isSetPasswordTokenValid(db, rawToken, new Date(now.getTime() + 31 * 60_000)),
      ).resolves.toBe(false);

      // Completing set-password consumes token, creates credential, and blocks replay.
      const password = "super-admin-passphrase-1";
      await completeSetPasswordToken(db, auth, {
        token: rawToken,
        newPassword: password,
        now: new Date(now.getTime() + 60_000),
      });

      await expect(
        completeSetPasswordToken(db, auth, {
          token: rawToken,
          newPassword: "another-password-123",
          now: new Date(now.getTime() + 120_000),
        }),
      ).rejects.toThrow(InvalidSetPasswordTokenError);

      // User can sign in with the newly set password.
      const signInRes = await auth.handler(
        new Request(`${BASE_URL}/api/auth/sign-in/email`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: BASE_URL },
          body: JSON.stringify({ email, password }),
        }),
      );
      expect(signInRes.status).toBe(200);
    }));

  it("records session re-authentication timestamp without altering createdAt", () =>
    withRollback(async (db) => {
      const u = await makeUser(db);
      const createdAt = new Date("2026-11-27T08:00:00.000Z");
      const [sess] = await db
        .insert(schema.session)
        .values({
          userId: u.id,
          token: randomBytes(24).toString("hex"),
          expiresAt: new Date("2026-12-04T08:00:00.000Z"),
          createdAt,
        })
        .returning();

      const thirtyMinLater = new Date("2026-11-27T08:30:00.000Z");
      expect(isFreshAuth(sess, 15, thirtyMinLater)).toBe(false);

      await expect(recordSessionReauth(db, sess!.id, thirtyMinLater)).resolves.toBe(true);
      const [updated] = await db
        .select()
        .from(schema.session)
        .where(eq(schema.session.id, sess!.id));
      expect(updated!.createdAt.getTime()).toBe(createdAt.getTime());
      expect(updated!.reauthAt?.getTime()).toBe(thirtyMinLater.getTime());
      expect(isFreshAuth(updated, 15, new Date("2026-11-27T08:40:00.000Z"))).toBe(true);
    }));
});

describe("bootstrap:super-admin CLI", () => {
  it("runs end-to-end against _test DB, writes grant + audit, and refuses duplicates", async () => {
    const email = `cli.sa.${randomUUID().slice(0, 8)}@staff.mirai.test`;
    const coreDir = new URL("../..", import.meta.url).pathname;
    const owner = testOwnerPool();
    const db = testDb();
    let createdUserId: string | undefined;

    try {
      const { stdout } = await execFileAsync(
        "pnpm",
        ["bootstrap:super-admin", "--email", email, "--test"],
        { cwd: coreDir },
      );

      expect(stdout).toContain("created super_admin grant");
      expect(stdout).toContain("/set-password?token=");

      const [userRow] = await db.select().from(schema.user).where(eq(schema.user.email, email));
      expect(userRow).toBeDefined();
      createdUserId = userRow!.id;

      const [grantRow] = await db
        .select()
        .from(schema.roleAssignment)
        .where(eq(schema.roleAssignment.userId, createdUserId));
      expect(grantRow?.role).toBe("super_admin");
      expect(grantRow?.revokedAt).toBeNull();

      const [auditRow] = await db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.entityId, grantRow!.id));
      expect(auditRow?.action).toBe("role.assign");
      expect(auditRow?.actorRoles).toEqual(["system:bootstrap"]);

      // Second CLI run for the same email must refuse with non-zero exit code.
      await expect(
        execFileAsync("pnpm", ["bootstrap:super-admin", "--email", email, "--test"], {
          cwd: coreDir,
        }),
      ).rejects.toMatchObject({ code: 1 });
    } finally {
      if (createdUserId) {
        await owner.query(
          "DELETE FROM audit_log WHERE entity_id IN (SELECT id::text FROM role_assignment WHERE user_id = $1) OR after->>'userId' = $2",
          [createdUserId, createdUserId],
        );
        await owner.query("DELETE FROM activation_token WHERE user_id = $1", [createdUserId]);
        await owner.query("DELETE FROM role_assignment WHERE user_id = $1", [createdUserId]);
        await owner.query('DELETE FROM "user" WHERE id = $1', [createdUserId]);
      }
    }
  });
});
