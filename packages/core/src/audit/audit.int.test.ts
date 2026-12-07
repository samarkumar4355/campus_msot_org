import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema } from "@campus-msot/db";
import { makeCampus, makeUser } from "@campus-msot/db/test-fixtures";
import { withRollback } from "@campus-msot/db/test-harness";

import { REDACTED } from "../log";
import { writeAudit } from "./index";

describe("writeAudit", () => {
  it("writes an insert-only system audit row and redacts sensitive fields", () =>
    withRollback(async (db) => {
      const row = await writeAudit(
        {
          actor: { kind: "system", label: "system:bootstrap" },
          action: "role.assign",
          entityType: "role_assignment",
          entityId: "grant-1",
          before: null,
          after: { role: "super_admin", token: "should-never-persist" },
          meta: { password: "secret", reason: "initial setup" },
          requestId: "req-bootstrap-1",
        },
        db,
      );

      expect(row.actorUserId).toBeNull();
      expect(row.actorRoles).toEqual(["system:bootstrap"]);
      expect(row.action).toBe("role.assign");
      expect(row.entityType).toBe("role_assignment");
      expect(row.entityId).toBe("grant-1");
      expect(row.after).toEqual({ role: "super_admin", token: REDACTED });
      expect(row.meta).toEqual({ password: REDACTED, reason: "initial setup" });
      expect(row.requestId).toBe("req-bootstrap-1");

      const [stored] = await db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.id, row.id));
      expect(stored?.id).toBe(row.id);
    }));

  it("records user actor, roles, campusId, and ipHash", () =>
    withRollback(async (db) => {
      const campus = await makeCampus(db);
      const user = await makeUser(db);
      const row = await writeAudit(
        {
          actor: {
            kind: "user",
            userId: user.id,
            roles: ["super_admin"],
            ipHash: "abc123",
            userAgent: "vitest",
          },
          action: "role.assign",
          entityType: "role_assignment",
          entityId: "grant-2",
          campusId: campus.id,
        },
        db,
      );
      expect(row.actorUserId).toBe(user.id);
      expect(row.actorRoles).toEqual(["super_admin"]);
      expect(row.campusId).toBe(campus.id);
      expect(row.ipHash).toBe("abc123");
      expect(row.userAgent).toBe("vitest");
    }));

  it("rejects empty action or entityType", () =>
    withRollback(async (db) => {
      await expect(
        writeAudit({ actor: { kind: "anonymous" }, action: " ", entityType: "user" }, db),
      ).rejects.toThrow(RangeError);
      await expect(
        writeAudit({ actor: { kind: "anonymous" }, action: "x", entityType: "" }, db),
      ).rejects.toThrow(RangeError);
    }));
});
