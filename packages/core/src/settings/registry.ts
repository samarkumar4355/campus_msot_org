import { z } from "zod";

import {
  NON_ANONYMOUS_AUDIENCES,
  validatePrivacyFieldAudiences,
  type NonAnonymousAudience,
} from "../authz/fields";

/**
 * Typed registry of `system_setting` keys (plan.md §9.3, §20 "Configuration values").
 * Every key has a Zod schema and a default. A missing row means "use the default"; a stored value
 * that fails its schema is an error (it can only come from a manual DB edit, since `setSetting`
 * validates).
 *
 * Included: the §20 values whose consumers are in the current build plan (prompts.md §4).
 * Not settings keys, on purpose:
 *  - allowed student/staff domains: rows in `allowed_email_domain` (OQ-01);
 *  - scoring configuration and category thresholds: `scoring_config_version` (Phase 16);
 *  - OSS policy: `oss_policy_version` (Phase 12);
 *  - runner limits, anonymous attempt retention: deferred Interview Practice (prompts.md §12);
 *  - opportunity-source sync cadence: deferred automated ingestion (prompts.md §13).
 */

const positiveInt = (max: number) => z.number().int().min(1).max(max);
const window = z.strictObject({
  limit: positiveInt(10_000),
  windowMinutes: positiveInt(24 * 60),
});

export interface SettingDefinition<S extends z.ZodType = z.ZodType> {
  schema: S;
  default: z.output<S>;
  /** What the value controls, and where plan.md defines it. */
  description: string;
  /** Phase whose code reads it. */
  consumer: string;
}

function define<S extends z.ZodType>(definition: SettingDefinition<S>): SettingDefinition<S> {
  return definition;
}

export const SETTINGS = {
  "retention.deactivatedContactYears": define({
    schema: positiveInt(100),
    default: 2,
    description:
      "Years after deactivation before clearing contact fields; pending OQ-24 legal approval (§10.6).",
    consumer: "Phase 24 (daily retention purge)",
  }),
  "review.mentorRubric": define({
    schema: z.string().trim().min(1).max(4000),
    default:
      "Draft rubric, pending HQ approval. 1: minimal working result; 2: basic implementation; 3: complete and usable; 4: strong engineering and documented use; 5: exceptional quality and demonstrated impact.",
    description: "Project mentor rating guidance (1–5); OQ-13 requires HQ approval of the draft.",
    consumer: "Phase 13 verification",
  }),
  "directory.crossCampus": define({
    schema: z.boolean(),
    default: true,
    description: "Students may browse permitted profile fields across campuses (DS-3, OQ-04).",
    consumer: "Phase 20 (directory)",
  }),
  "leaderboard.studentScope": define({
    schema: z.enum(["cohort", "campus", "all"]),
    default: "cohort",
    description: "How wide a student's leaderboard reads are (DS-3).",
    consumer: "Phase 14 (leaderboards)",
  }),
  "sync.stalenessThresholds": define({
    schema: z.strictObject({ apiHours: positiveInt(24 * 365), manualDays: positiveInt(365) }),
    default: { apiHours: 72, manualDays: 45 },
    description: "When synced (API) or manually verified platform data is shown as stale (§12.6).",
    consumer: "Phases 11 and 14 (sync state, manual stats)",
  }),
  "sync.cadenceHours": define({
    schema: z.strictObject({ github: positiveInt(24 * 7), codeforces: positiveInt(24 * 7) }),
    default: { github: 24, codeforces: 12 },
    description: "How often each official-API adapter re-syncs an account (§8.3, §20).",
    consumer: "Phases 11 and 12 (worker schedules)",
  }),
  "opportunities.closingSoonDays": define({
    schema: positiveInt(90),
    default: 7,
    description: 'Deadline window that marks an opportunity "closing soon" (§11.6).',
    consumer: "Phase 18 (opportunities)",
  }),
  "opportunities.autoArchiveDays": define({
    schema: positiveInt(365),
    default: 14,
    description: "Days after the deadline before an opportunity is auto-archived (§11.6).",
    consumer: "Phase 18 (lifecycle job)",
  }),
  "exports.fileTtlHours": define({
    schema: positiveInt(24 * 7),
    default: 24,
    description: "How long a generated export file is kept (§9.11 export_job, §14.2).",
    consumer: "Phases 8 and 23 (exports)",
  }),
  "rateLimits.auth": define({
    schema: z.strictObject({
      loginPerEmail: window,
      loginPerIp: window,
      activationPerEmail: window,
      activationPerIp: window,
      resetPerEmail: window,
      rollNumberAttemptsPerToken: positiveInt(100),
    }),
    default: {
      loginPerEmail: { limit: 5, windowMinutes: 15 },
      loginPerIp: { limit: 30, windowMinutes: 15 },
      activationPerEmail: { limit: 5, windowMinutes: 60 },
      activationPerIp: { limit: 20, windowMinutes: 60 },
      resetPerEmail: { limit: 3, windowMinutes: 60 },
      rollNumberAttemptsPerToken: 5,
    },
    description: "Authentication and activation rate limits (§10.1 item 8).",
    consumer: "Phases 4 and 6 (login, reset, activation)",
  }),
  "security.requireMfaForCampusAdmins": define({
    schema: z.boolean(),
    default: false,
    description:
      "Campus admins must enrol TOTP before using /admin; staff invites then require TOTP at accept (§10.1 item 4).",
    consumer: "Phase 7 (staff invites, /admin guard)",
  }),
  "rateLimits.profileSavesPerHour": define({
    schema: positiveInt(1_000),
    default: 30,
    description: "Profile saves allowed per student per hour (§11.2).",
    consumer: "Phase 10 (profile editing)",
  }),
  "privacy.fieldAudience": define({
    schema: z
      .record(z.string(), z.enum(NON_ANONYMOUS_AUDIENCES))
      .superRefine((value, ctx) => {
        const checked = validatePrivacyFieldAudiences(value);
        if (!checked.ok) {
          for (const issue of checked.issues) {
            ctx.addIssue({ code: "custom", path: [issue.path], message: issue.message });
          }
        }
      })
      .transform((value): Record<string, NonAnonymousAudience> => {
        const checked = validatePrivacyFieldAudiences(value);
        return checked.ok ? checked.value : value;
      }),
    default: {},
    description: "HQ per-field audience overrides within registry hard maximums (§4.5, §11.12).",
    consumer: "Phase 20 (field privacy & directory)",
  }),
} as const;

export type Settings = typeof SETTINGS;
export type SettingKey = keyof Settings;
export type SettingValue<K extends SettingKey> = z.output<Settings[K]["schema"]>;

export const SETTING_KEYS = Object.keys(SETTINGS) as SettingKey[];

export function isSettingKey(key: string): key is SettingKey {
  return Object.hasOwn(SETTINGS, key);
}

/** Every key with its default value, e.g. for `seed:prod-bootstrap`. */
export function settingDefaults(): Array<{ key: SettingKey; value: unknown }> {
  return SETTING_KEYS.map((key) => ({ key, value: structuredClone(SETTINGS[key].default) }));
}
