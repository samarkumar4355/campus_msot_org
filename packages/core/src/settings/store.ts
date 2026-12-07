import { eq } from "drizzle-orm";

import { getDb, type Executor, schema } from "@campus-msot/db";

import { isSettingKey, SETTINGS, type SettingKey, type SettingValue } from "./registry";

/**
 * INTERNAL settings access. No authorization and no audit here: Phase 5 wraps `setSetting` in
 * `action()` (Super Admin only, fresh re-auth for privacy/domain settings, audited).
 */

export class SettingValidationError extends Error {
  override name = "SettingValidationError";
  constructor(
    readonly key: string,
    readonly issues: string[],
  ) {
    super(`setting "${key}" is invalid: ${issues.join("; ")}`);
  }
}

function parse<K extends SettingKey>(key: K, value: unknown): SettingValue<K> {
  const result = SETTINGS[key].schema.safeParse(value);
  if (!result.success) {
    throw new SettingValidationError(
      key,
      result.error.issues.map((issue) => `${issue.path.join(".") || "(value)"}: ${issue.message}`),
    );
  }
  return result.data as SettingValue<K>;
}

function assertKnown(key: string): asserts key is SettingKey {
  if (!isSettingKey(key)) throw new SettingValidationError(key, ["unknown setting key"]);
}

/**
 * Current value of `key`: the stored row (validated) or, if there is none, the default. Pass
 * `undefined` for `db` to use the default pool (server components cannot import @campus-msot/db).
 */
export async function getSetting<K extends SettingKey>(
  db: Executor | undefined,
  key: K,
): Promise<SettingValue<K>> {
  assertKnown(key);
  const rows = await (db ?? getDb())
    .select({ value: schema.systemSetting.value })
    .from(schema.systemSetting)
    .where(eq(schema.systemSetting.key, key))
    .limit(1);
  const row = rows[0];
  if (!row) return structuredClone(SETTINGS[key].default) as SettingValue<K>;
  return parse(key, row.value);
}

/** Validate and store `value` for `key` (insert or update). Returns the stored value. */
export async function setSetting<K extends SettingKey>(
  db: Executor,
  key: K,
  value: SettingValue<K>,
  options: { updatedBy?: string | null } = {},
): Promise<SettingValue<K>> {
  assertKnown(key);
  const parsed = parse(key, value);
  const updatedBy = options.updatedBy ?? null;
  await db
    .insert(schema.systemSetting)
    .values({ key, value: parsed, updatedBy })
    .onConflictDoUpdate({
      target: schema.systemSetting.key,
      set: { value: parsed, updatedBy },
    });
  return parsed;
}

export interface SettingDetails<K extends SettingKey> {
  readonly key: K;
  readonly value: SettingValue<K>;
  readonly defaultValue: SettingValue<K>;
  /** True when no row is stored (the default applies). */
  readonly isDefault: boolean;
  readonly updatedAt: Date | null;
  readonly updatedByName: string | null;
}

/** Value, default, last editor and time of `key` (for the HQ settings UI, Prompt 7.4). */
export async function getSettingDetails<K extends SettingKey>(
  db: Executor | undefined,
  key: K,
): Promise<SettingDetails<K>> {
  assertKnown(key);
  const rows = await (db ?? getDb())
    .select({
      value: schema.systemSetting.value,
      updatedAt: schema.systemSetting.updatedAt,
      updatedByName: schema.user.name,
    })
    .from(schema.systemSetting)
    .leftJoin(schema.user, eq(schema.user.id, schema.systemSetting.updatedBy))
    .where(eq(schema.systemSetting.key, key))
    .limit(1);
  const row = rows[0];
  const defaultValue = structuredClone(SETTINGS[key].default) as SettingValue<K>;
  return {
    key,
    value: row ? parse(key, row.value) : defaultValue,
    defaultValue,
    isDefault: !row,
    updatedAt: row?.updatedAt ?? null,
    updatedByName: row?.updatedByName ?? null,
  };
}
