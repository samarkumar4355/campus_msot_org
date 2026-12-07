import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { type Executor, withRollback } from "@campus-msot/db/test-harness";

import { bootstrapSettings } from "./bootstrap";
import { SETTING_KEYS } from "./registry";
import { getSetting, setSetting } from "./store";

async function counts(db: Executor) {
  type Counts = Record<
    | "student"
    | "allowed_email_domain"
    | "campus"
    | "enrolment"
    | "external_account"
    | "system_setting",
    number
  >;
  const r = await db.execute<Counts>(sql`
    SELECT (SELECT count(*)::int FROM student)              AS student,
           (SELECT count(*)::int FROM allowed_email_domain) AS allowed_email_domain,
           (SELECT count(*)::int FROM campus)               AS campus,
           (SELECT count(*)::int FROM enrolment)            AS enrolment,
           (SELECT count(*)::int FROM external_account)     AS external_account,
           (SELECT count(*)::int FROM system_setting)       AS system_setting`);
  return r.rows[0]!;
}

describe("seed:prod-bootstrap (bootstrapSettings)", () => {
  it("creates settings defaults only: zero student, domain, campus rows", () =>
    withRollback(async (db) => {
      await db.execute(sql`DELETE FROM system_setting`);
      const before = await counts(db);
      const result = await bootstrapSettings(db);
      const after = await counts(db);

      expect(result).toEqual({
        settingsInserted: SETTING_KEYS.length,
        settingsKept: 0,
        scoringConfigInserted: true,
      });
      expect(after.student - before.student).toBe(0);
      expect(after.allowed_email_domain - before.allowed_email_domain).toBe(0);
      expect(after.campus - before.campus).toBe(0);
      expect(after.enrolment - before.enrolment).toBe(0);
      expect(after.external_account - before.external_account).toBe(0);
      expect(after.system_setting).toBe(SETTING_KEYS.length);
    }));

  it("is idempotent and never overwrites a value HQ already changed", () =>
    withRollback(async (db) => {
      await db.execute(sql`DELETE FROM system_setting`);
      await setSetting(db, "leaderboard.studentScope", "campus");
      const first = await bootstrapSettings(db);
      const second = await bootstrapSettings(db);
      expect(first).toEqual({
        settingsInserted: SETTING_KEYS.length - 1,
        settingsKept: 1,
        scoringConfigInserted: true,
      });
      expect(second).toEqual({
        settingsInserted: 0,
        settingsKept: SETTING_KEYS.length,
        scoringConfigInserted: false,
      });
      expect((await counts(db)).system_setting).toBe(SETTING_KEYS.length);
      await expect(getSetting(db, "leaderboard.studentScope")).resolves.toBe("campus");
      await expect(getSetting(db, "exports.fileTtlHours")).resolves.toBe(24);
    }));
});
