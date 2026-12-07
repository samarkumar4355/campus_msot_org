/**
 * `seed:prod-bootstrap` writer: inserts settings defaults and scoring config v1 (G5, §9.12).
 * Never creates users, students, campuses or email domains. Idempotent and non-destructive: an
 * existing row (e.g. a value HQ already changed) is never overwritten.
 *
 * The default values come from the typed registry in `@campus-msot/core/settings`, which owns the
 * Zod schemas; this package must not import core (core depends on db), so they are passed in.
 * Assessment types were removed: SGPA is the only academic mark kept.
 */
import { scoringConfigVersion, systemSetting } from "../src/schema";

import type { Executor } from "../src/client";

export interface BootstrapInput {
  settings: ReadonlyArray<{ key: string; value: unknown }>;
  scoringConfigV1?: Record<string, unknown>;
}

export async function seedProdBootstrap(
  db: Executor,
  input: BootstrapInput,
): Promise<{ settingsInserted: number; settingsKept: number; scoringConfigInserted: boolean }> {
  const scoring =
    input.scoringConfigV1 === undefined
      ? []
      : await db
          .insert(scoringConfigVersion)
          .values({
            version: 1,
            status: "active",
            config: input.scoringConfigV1,
            note: "v1 defaults (OQ-13)",
          })
          .onConflictDoNothing({ target: scoringConfigVersion.version })
          .returning({ id: scoringConfigVersion.id });
  if (input.settings.length === 0)
    return { settingsInserted: 0, settingsKept: 0, scoringConfigInserted: scoring.length === 1 };
  const inserted = await db
    .insert(systemSetting)
    .values(input.settings.map(({ key, value }) => ({ key, value })))
    .onConflictDoNothing({ target: systemSetting.key })
    .returning({ key: systemSetting.key });
  return {
    settingsInserted: inserted.length,
    settingsKept: input.settings.length - inserted.length,
    scoringConfigInserted: scoring.length === 1,
  };
}
