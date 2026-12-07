// HQ global settings (Prompt 7.4; plan.md §11.12 "Global controls", §20, §4.6 DS-3). Super Admin
// only. Email-domain rows live in `allowed_email_domain` (OQ-01); typed values live in
// `system_setting` and are read and validated through `@campus-msot/core/settings`.
import { and, asc, eq } from "drizzle-orm";

import { getDb, schema, type Executor } from "@campus-msot/db";

import {
  allRegisteredFields,
  AUDIENCE_RANK,
  effectiveThreshold,
  NON_ANONYMOUS_AUDIENCES,
  NotFoundError,
  validatePrivacyFieldAudiences,
  ValidationError,
  type EntityKey,
  type FieldAudienceCeiling,
  type NonAnonymousAudience,
  type Scope,
} from "../authz";
import {
  getSetting,
  getSettingDetails,
  setSetting,
  type SettingDetails,
  type SettingKey,
  type SettingValue,
} from "../settings";
import { assertHqScope } from "./hq-structure";
import { mapConstraintErrors, RuleViolationError } from "./rules";

const { allowedEmailDomain, campus } = schema;

export type EmailDomainKind = "student" | "staff";

/**
 * A bare host name in lower case with at least one dot (`students.mirai.edu`), or the same with an
 * explicit `*.` prefix for "any subdomain" (`*.mirai.edu`). Mirrors the DB check (migration 0007).
 */
export const EMAIL_DOMAIN_PATTERN =
  /^(\*\.)?[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

/** Normalise and validate a domain as typed by HQ; returns the stored form or a message. */
export function parseEmailDomainInput(
  raw: string,
): { ok: true; domain: string } | { ok: false; message: string } {
  const domain = raw.trim().toLowerCase();
  if (!domain) return { ok: false, message: "Enter a domain such as students.mirai.edu." };
  if (domain.includes("@"))
    return { ok: false, message: "Enter only the part after @, e.g. students.mirai.edu." };
  if (domain.includes("://") || domain.includes("/")) {
    return { ok: false, message: "Enter a domain, not a web address." };
  }
  if (domain.includes("*") && !domain.startsWith("*.")) {
    return {
      ok: false,
      message: "A wildcard is allowed only as a leading “*.”, e.g. *.mirai.edu.",
    };
  }
  if (domain.length > 253 || !EMAIL_DOMAIN_PATTERN.test(domain)) {
    return {
      ok: false,
      message: "Enter a valid domain with at least one dot, e.g. students.mirai.edu.",
    };
  }
  return { ok: true, domain };
}

export interface EmailDomainRow {
  readonly id: string;
  readonly domain: string;
  readonly kind: EmailDomainKind;
  readonly active: boolean;
  readonly campusHintId: string | null;
  readonly campusHintLabel: string | null;
  readonly updatedAt: Date;
}

export async function listEmailDomains(
  scope: Scope,
  db: Executor = getDb(),
): Promise<EmailDomainRow[]> {
  assertHqScope(scope);
  const rows = await db
    .select({
      id: allowedEmailDomain.id,
      domain: allowedEmailDomain.domain,
      kind: allowedEmailDomain.kind,
      active: allowedEmailDomain.active,
      campusHintId: allowedEmailDomain.campusHintId,
      campusName: campus.name,
      campusDisplayLabel: campus.displayLabel,
      updatedAt: allowedEmailDomain.updatedAt,
    })
    .from(allowedEmailDomain)
    .leftJoin(campus, eq(campus.id, allowedEmailDomain.campusHintId))
    .orderBy(asc(allowedEmailDomain.kind), asc(allowedEmailDomain.domain));
  return rows.map((r) => ({
    id: r.id,
    domain: r.domain,
    kind: r.kind,
    active: r.active,
    campusHintId: r.campusHintId,
    campusHintLabel: r.campusDisplayLabel ?? r.campusName ?? null,
    updatedAt: r.updatedAt,
  }));
}

export type EmailDomainSnapshot = Pick<
  EmailDomainRow,
  "id" | "domain" | "kind" | "active" | "campusHintId"
>;

export async function addEmailDomain(
  db: Executor,
  input: { domain: string; kind: EmailDomainKind; campusHintId: string | null },
): Promise<EmailDomainSnapshot> {
  const parsed = parseEmailDomainInput(input.domain);
  if (!parsed.ok) throw new RuleViolationError(parsed.message, "domain", "domain_format");
  if (input.campusHintId) {
    const [hint] = await db
      .select({ status: campus.status })
      .from(campus)
      .where(eq(campus.id, input.campusHintId))
      .limit(1);
    if (!hint || hint.status === "archived") {
      throw new RuleViolationError(
        "Choose a campus from the list.",
        "campusHintId",
        "domain_campus_hint",
      );
    }
  }
  const [existing] = await db
    .select({ id: allowedEmailDomain.id, active: allowedEmailDomain.active })
    .from(allowedEmailDomain)
    .where(
      and(eq(allowedEmailDomain.domain, parsed.domain), eq(allowedEmailDomain.kind, input.kind)),
    )
    .limit(1);
  if (existing) {
    throw new RuleViolationError(
      existing.active
        ? `${parsed.domain} is already an allowed ${input.kind} domain.`
        : `${parsed.domain} is already listed as a deactivated ${input.kind} domain. Reactivate it instead.`,
      "domain",
      "domain_exists",
    );
  }
  const [row] = await mapConstraintErrors(
    () =>
      db
        .insert(allowedEmailDomain)
        .values({
          domain: parsed.domain,
          kind: input.kind,
          campusHintId: input.campusHintId,
          active: true,
        })
        .returning(),
    {
      allowed_email_domain_domain_kind_key: {
        message: "That domain is already listed.",
        field: "domain",
        code: "domain_exists",
      },
      allowed_email_domain_format_check: {
        message: "Enter a valid domain.",
        field: "domain",
        code: "domain_format",
      },
    },
  );
  if (!row) throw new Error("domain insert returned no row");
  return {
    id: row.id,
    domain: row.domain,
    kind: row.kind,
    active: row.active,
    campusHintId: row.campusHintId,
  };
}

/** Deactivate (or reactivate) a domain. Rows are kept so the history stays readable. */
export async function setEmailDomainActive(
  db: Executor,
  input: { domainId: string; active: boolean },
): Promise<{ before: EmailDomainSnapshot; after: EmailDomainSnapshot }> {
  const [row] = await db
    .select()
    .from(allowedEmailDomain)
    .where(eq(allowedEmailDomain.id, input.domainId))
    .for("update")
    .limit(1);
  if (!row) throw new NotFoundError("Email domain not found.");
  if (row.active === input.active) {
    throw new RuleViolationError(
      `${row.domain} is already ${input.active ? "active" : "deactivated"}.`,
      undefined,
      "domain_unchanged",
    );
  }
  await db
    .update(allowedEmailDomain)
    .set({ active: input.active })
    .where(eq(allowedEmailDomain.id, row.id));
  const before: EmailDomainSnapshot = {
    id: row.id,
    domain: row.domain,
    kind: row.kind,
    active: row.active,
    campusHintId: row.campusHintId,
  };
  return { before, after: { ...before, active: input.active } };
}

/** The settings shown on /hq/settings (Prompt 7.4) and /hq/settings/privacy (Prompt 20.2). */
export const HQ_EDITABLE_SETTING_KEYS = [
  "directory.crossCampus",
  "leaderboard.studentScope",
  "sync.stalenessThresholds",
  "rateLimits.auth",
  "security.requireMfaForCampusAdmins",
  "privacy.fieldAudience",
] as const satisfies readonly SettingKey[];

export type HqEditableSettingKey = (typeof HQ_EDITABLE_SETTING_KEYS)[number];

export type HqSettingsView = { readonly [K in HqEditableSettingKey]: SettingDetails<K> };

export async function getHqSettingsView(scope: Scope, db?: Executor): Promise<HqSettingsView> {
  assertHqScope(scope);
  const [crossCampus, studentScope, staleness, rateLimits, mfa, fieldAudience] = await Promise.all([
    getSettingDetails(db, "directory.crossCampus"),
    getSettingDetails(db, "leaderboard.studentScope"),
    getSettingDetails(db, "sync.stalenessThresholds"),
    getSettingDetails(db, "rateLimits.auth"),
    getSettingDetails(db, "security.requireMfaForCampusAdmins"),
    getSettingDetails(db, "privacy.fieldAudience"),
  ]);
  return {
    "directory.crossCampus": crossCampus,
    "leaderboard.studentScope": studentScope,
    "sync.stalenessThresholds": staleness,
    "rateLimits.auth": rateLimits,
    "security.requireMfaForCampusAdmins": mfa,
    "privacy.fieldAudience": fieldAudience,
  };
}

export type SettingsPatch = { readonly [K in HqEditableSettingKey]?: SettingValue<K> };

export interface SettingsChange {
  readonly keys: readonly HqEditableSettingKey[];
  readonly before: Partial<Record<HqEditableSettingKey, unknown>>;
  readonly after: Partial<Record<HqEditableSettingKey, unknown>>;
}

/**
 * Validate (Zod, via `setSetting`) and store each value in `patch`, recording who changed it.
 * Only keys whose value actually changes are written and reported (for the audit row).
 */
export async function updateHqSettings(
  db: Executor,
  input: { actorUserId: string; patch: SettingsPatch },
): Promise<SettingsChange> {
  const keys: HqEditableSettingKey[] = [];
  const before: Partial<Record<HqEditableSettingKey, unknown>> = {};
  const after: Partial<Record<HqEditableSettingKey, unknown>> = {};
  for (const key of HQ_EDITABLE_SETTING_KEYS) {
    if (!(key in input.patch)) continue;
    const next = input.patch[key];
    if (next === undefined) continue;
    const current = await getSetting(db, key);
    if (JSON.stringify(current) === JSON.stringify(next)) continue;
    after[key] = await setSetting(db, key, next as never, { updatedBy: input.actorUserId });
    before[key] = current;
    keys.push(key);
  }
  if (keys.length === 0) {
    throw new RuleViolationError("Nothing changed.", undefined, "settings_unchanged");
  }
  return { keys, before, after };
}

export interface PrivacyFieldRow {
  readonly fieldKey: string;
  readonly entity: EntityKey;
  readonly key: string;
  readonly currentAudience: FieldAudienceCeiling;
  readonly defaultAudience: FieldAudienceCeiling;
  readonly maxAudience: FieldAudienceCeiling;
  readonly sensitive: boolean;
  readonly selfVisible: boolean;
  readonly studentOptInAudience: FieldAudienceCeiling | null;
  readonly editable: boolean;
  readonly allowedOptions: readonly NonAnonymousAudience[];
}

export interface HqPrivacySettingsView {
  readonly fields: readonly PrivacyFieldRow[];
  readonly updatedAt: Date | null;
  readonly updatedByName: string | null;
  readonly isDefault: boolean;
}

export async function getHqPrivacySettingsView(
  scope: Scope,
  db?: Executor,
): Promise<HqPrivacySettingsView> {
  assertHqScope(scope);
  const details = await getSettingDetails(db, "privacy.fieldAudience");
  const hqAudiences = details.value;
  const fields: PrivacyFieldRow[] = allRegisteredFields().map((def) => {
    const fieldKey = `${def.entity}.${def.key}`;
    const currentAudience = effectiveThreshold(def, { hqAudiences });
    const editable = def.maxAudience !== "anonymous";
    const allowedOptions = editable
      ? NON_ANONYMOUS_AUDIENCES.filter(
          (aud) => AUDIENCE_RANK[aud] >= AUDIENCE_RANK[def.maxAudience],
        )
      : [];
    return {
      fieldKey,
      entity: def.entity,
      key: def.key,
      currentAudience,
      defaultAudience: def.defaultAudience,
      maxAudience: def.maxAudience,
      sensitive: def.sensitive,
      selfVisible: def.selfVisible,
      studentOptInAudience: def.studentOptInAudience ?? null,
      editable,
      allowedOptions,
    };
  });
  return {
    fields,
    updatedAt: details.updatedAt,
    updatedByName: details.updatedByName,
    isDefault: details.isDefault,
  };
}

export async function updatePrivacyFieldAudiences(
  db: Executor,
  input: { actorUserId: string; audiences: Readonly<Record<string, unknown>> },
): Promise<SettingsChange> {
  const checked = validatePrivacyFieldAudiences(input.audiences);
  if (!checked.ok) {
    throw new ValidationError("Invalid field-visibility settings.", checked.issues);
  }
  return updateHqSettings(db, {
    actorUserId: input.actorUserId,
    patch: { "privacy.fieldAudience": checked.value },
  });
}
