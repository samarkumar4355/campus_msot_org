import { seedProdBootstrap } from "@campus-msot/db/seed";

import { DEFAULT_SCORING_CONFIG_V1 } from "../scoring/config";
import { settingDefaults } from "./registry";

import type { Executor } from "@campus-msot/db";

/**
 * Production bootstrap: insert missing registry defaults and scoring config v1; never
 * users, students, campuses or domains. Existing values are kept.
 */
export function bootstrapSettings(db: Executor) {
  return seedProdBootstrap(db, {
    settings: settingDefaults(),
    scoringConfigV1: DEFAULT_SCORING_CONFIG_V1,
  });
}
