import { describe, expect, it } from "vitest";

import { isSettingKey, SETTING_KEYS, settingDefaults, SETTINGS } from "./registry";

// Must stay in sync with system_setting_key_format_check (migration 0001).
const DB_KEY_FORMAT = /^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/;

describe("settings registry", () => {
  it.each(SETTING_KEYS)(
    "%s: key matches the DB format and its default passes its schema",
    (key) => {
      expect(key).toMatch(DB_KEY_FORMAT);
      const definition = SETTINGS[key];
      expect(definition.schema.safeParse(definition.default).success).toBe(true);
      expect(definition.description.length).toBeGreaterThan(10);
      expect(definition.consumer).toMatch(/^Phases? \d+/);
    },
  );

  it("carries the plan.md §20 / §10.1 / §11.2 defaults", () => {
    expect(SETTINGS["directory.crossCampus"].default).toBe(true);
    expect(SETTINGS["leaderboard.studentScope"].default).toBe("cohort");
    expect(SETTINGS["sync.stalenessThresholds"].default).toEqual({ apiHours: 72, manualDays: 45 });
    expect(SETTINGS["sync.cadenceHours"].default).toEqual({ github: 24, codeforces: 12 });
    expect(SETTINGS["opportunities.closingSoonDays"].default).toBe(7);
    expect(SETTINGS["opportunities.autoArchiveDays"].default).toBe(14);
    expect(SETTINGS["exports.fileTtlHours"].default).toBe(24);
    expect(SETTINGS["rateLimits.auth"].default.loginPerEmail).toEqual({
      limit: 5,
      windowMinutes: 15,
    });
    expect(SETTINGS["rateLimits.auth"].default.rollNumberAttemptsPerToken).toBe(5);
    expect(SETTINGS["rateLimits.profileSavesPerHour"].default).toBe(30);
  });

  it("does not include deferred or table-backed configuration", () => {
    for (const key of SETTING_KEYS) {
      expect(key).not.toMatch(/runner|practice|anonymous|scoring|ossPolicy|domain/i);
    }
  });

  it("schemas reject wrong shapes (e.g. a widened leaderboard scope or extra keys)", () => {
    expect(SETTINGS["leaderboard.studentScope"].schema.safeParse("public").success).toBe(false);
    expect(
      SETTINGS["sync.stalenessThresholds"].schema.safeParse({ apiHours: 72, manualDays: 45, x: 1 })
        .success,
    ).toBe(false);
    expect(SETTINGS["exports.fileTtlHours"].schema.safeParse(0).success).toBe(false);
    expect(SETTINGS["directory.crossCampus"].schema.safeParse("true").success).toBe(false);
    expect(
      SETTINGS["privacy.fieldAudience"].schema.safeParse({
        "student_profile.bio": "campus_admin_student",
      }).success,
    ).toBe(true);
    expect(
      SETTINGS["privacy.fieldAudience"].schema.safeParse({
        "student_profile.bio": "anonymous",
      }).success,
    ).toBe(false);
    expect(
      SETTINGS["privacy.fieldAudience"].schema.safeParse({
        "student.rollNo": "members",
      }).success,
    ).toBe(false);
    expect(
      SETTINGS["privacy.fieldAudience"].schema.safeParse({
        "campus.name": "members",
      }).success,
    ).toBe(false);
    expect(
      SETTINGS["privacy.fieldAudience"].schema.safeParse({
        "unknown.field": "super_admin",
      }).success,
    ).toBe(false);
  });

  it("settingDefaults returns one row per key, as copies", () => {
    const rows = settingDefaults();
    expect(rows.map((r) => r.key)).toEqual(SETTING_KEYS);
    (rows.find((r) => r.key === "sync.cadenceHours")!.value as { github: number }).github = 1;
    expect(SETTINGS["sync.cadenceHours"].default.github).toBe(24);
  });

  it("isSettingKey rejects unknown and prototype keys", () => {
    expect(isSettingKey("directory.crossCampus")).toBe(true);
    expect(isSettingKey("nope.key")).toBe(false);
    expect(isSettingKey("toString")).toBe(false);
  });
});
