import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema } from "@campus-msot/db";
import { makeUser } from "@campus-msot/db/test-fixtures";
import { withRollback } from "@campus-msot/db/test-harness";

import { SETTINGS, type SettingKey } from "./registry";
import { getSetting, SettingValidationError, setSetting } from "./store";

describe("getSetting / setSetting (system_setting)", () => {
  it("returns the default when no row exists", () =>
    withRollback(async (db) => {
      await db
        .delete(schema.systemSetting)
        .where(eq(schema.systemSetting.key, "exports.fileTtlHours"));
      await expect(getSetting(db, "exports.fileTtlHours")).resolves.toBe(24);
      await expect(getSetting(db, "sync.cadenceHours")).resolves.toEqual({
        github: 24,
        codeforces: 12,
      });
    }));

  it("stores a validated value (upsert) with updated_by, and reads it back", () =>
    withRollback(async (db) => {
      const actor = (await makeUser(db)).id;
      await setSetting(db, "leaderboard.studentScope", "campus", { updatedBy: actor });
      await setSetting(db, "leaderboard.studentScope", "all", { updatedBy: actor });
      await expect(getSetting(db, "leaderboard.studentScope")).resolves.toBe("all");
      const rows = await db
        .select()
        .from(schema.systemSetting)
        .where(eq(schema.systemSetting.key, "leaderboard.studentScope"));
      expect(rows).toHaveLength(1);
      expect(rows[0]?.updatedBy).toBe(actor);
      expect(rows[0]?.value).toBe("all");
    }));

  it("rejects an invalid value without writing", () =>
    withRollback(async (db) => {
      await expect(
        setSetting(db, "leaderboard.studentScope", "public" as never),
      ).rejects.toBeInstanceOf(SettingValidationError);
      await expect(
        setSetting(db, "rateLimits.auth", {
          ...SETTINGS["rateLimits.auth"].default,
          loginPerEmail: { limit: 0, windowMinutes: 15 },
        }),
      ).rejects.toThrow(/loginPerEmail\.limit/);
      await expect(getSetting(db, "leaderboard.studentScope")).resolves.toBe("cohort");
    }));

  it("rejects an unknown key", () =>
    withRollback(async (db) => {
      await expect(getSetting(db, "nope.key" as SettingKey)).rejects.toThrow(/unknown setting key/);
      await expect(setSetting(db, "nope.key" as SettingKey, 1)).rejects.toThrow(
        /unknown setting key/,
      );
    }));

  it("refuses a stored value that fails its schema (manual DB edit) instead of guessing", () =>
    withRollback(async (db) => {
      await db.execute(
        sql`INSERT INTO system_setting (key, value) VALUES ('directory.crossCampus', '"yes"'::jsonb)
            ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      );
      await expect(getSetting(db, "directory.crossCampus")).rejects.toBeInstanceOf(
        SettingValidationError,
      );
    }));
});
