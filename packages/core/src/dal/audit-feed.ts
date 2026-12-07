import { sql } from "drizzle-orm";
import { z } from "zod";

import { getDb, type Executor } from "@campus-msot/db";

import {
  FIELD_REGISTRY,
  ForbiddenError,
  isFieldAllowed,
  ValidationError,
  type Audience,
  type EntityKey,
  type FieldOverrides,
  type Scope,
} from "../authz";
import { MAX_SYNC_EXPORT_ROWS } from "../exports/limits";
import { type AuditQuery } from "../list";
import { redact } from "../log";
import { administrativeCampus } from "./campus-operations";
import { getHqFieldAudiences, getMemberFieldOverrides } from "./profile-visibility";

import type { HqCampusOption } from "./hq-structure";

type JsonValue = z.infer<ReturnType<typeof z.json>>;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function safeFieldValue(value: unknown): JsonValue | undefined {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (Array.isArray(value)) {
    const safe = value.map(safeFieldValue);
    return safe.every((entry) => entry !== undefined) ? safe : undefined;
  }
  if (!record(value)) return undefined;
  const keys = Object.keys(value);
  if (!keys.every((key) => ["before", "after", "from", "to", "old", "new"].includes(key)))
    return undefined;
  const pairs = keys.map((key) => [key, safeFieldValue(value[key])] as const);
  return pairs.every(([, entry]) => entry !== undefined)
    ? (Object.fromEntries(pairs) as Record<string, JsonValue>)
    : undefined;
}

export interface AuditDiff {
  readonly before: JsonValue;
  readonly after: JsonValue;
  readonly redacted: boolean;
}

/** Fail closed for unknown entities, sensitive fields and unexpected nested payload shapes. */
export function projectAuditDiff(
  entityType: string,
  action: string,
  before: unknown,
  after: unknown,
  audience: Audience,
  overrides: FieldOverrides = {},
): AuditDiff {
  if (audience === "super_admin")
    return {
      before: z.json().parse(redact(before)),
      after: z.json().parse(redact(after)),
      redacted: false,
    };
  if (!["campus_admin_staff", "campus_admin_student"].includes(audience))
    throw new ForbiddenError("Administrator access is required.");
  const academic =
    /^(academic(?:\.|_|$)|semester_result$|internal_assessment$)/u.test(entityType) ||
    action.startsWith("academic.");
  const fields = Object.hasOwn(FIELD_REGISTRY, entityType)
    ? FIELD_REGISTRY[entityType as EntityKey]
    : undefined;
  if (academic || !fields)
    return { before: null, after: null, redacted: before !== null || after !== null };
  const project = (value: unknown): JsonValue => {
    if (!record(value)) return null;
    const result: Record<string, JsonValue> = {};
    for (const [key, inner] of Object.entries(value)) {
      const canonical = key.replace(/_([a-z])/gu, (_match: string, character: string) =>
        character.toUpperCase(),
      );
      const definition = fields.find((field) => field.key === canonical);
      if (!definition || definition.sensitive || !isFieldAllowed(definition, audience, overrides))
        continue;
      const safe = safeFieldValue(inner);
      if (safe !== undefined) result[canonical] = safe;
    }
    return Object.keys(result).length ? result : null;
  };
  const safeBefore = project(before),
    safeAfter = project(after);
  return {
    before: safeBefore,
    after: safeAfter,
    redacted:
      JSON.stringify(safeBefore) !== JSON.stringify(before) ||
      JSON.stringify(safeAfter) !== JSON.stringify(after),
  };
}

const rawSchema = z.object({
  id: z.uuid(),
  at: z.string(),
  actorId: z.string().nullable(),
  actor: z.string(),
  action: z.string(),
  entityType: z.string(),
  entityId: z.string().nullable(),
  campusId: z.string().nullable(),
  campus: z.string().nullable(),
  before: z.json(),
  after: z.json(),
  meta: z.json(),
  ipHash: z.string().nullable(),
  userAgent: z.string().nullable(),
  requestId: z.string().nullable(),
});
type RawAuditRow = z.infer<typeof rawSchema>;
export interface AuditFeedRow extends AuditDiff {
  readonly id: string;
  readonly at: string;
  readonly actorId: string | null;
  readonly actor: string;
  readonly action: string;
  readonly entityType: string;
  readonly entityId: string | null;
  readonly campusId: string | null;
  readonly campus: string | null;
  readonly metadata?: JsonValue;
}
export interface AuditFeedPage {
  readonly total: number;
  readonly rows: readonly AuditFeedRow[];
}

export async function listAuditCampusOptions(
  scope: Scope,
  db: Executor = getDb(),
): Promise<readonly HqCampusOption[]> {
  administrativeCampus(scope, sql`id`);
  if (scope.audience !== "super_admin") throw new ForbiddenError("HQ access is required.");
  const result = await db.execute<{
    id: string;
    slug: string;
    status: HqCampusOption["status"];
    label: string;
  }>(
    sql`SELECT id, slug, status, name || CASE WHEN status = 'archived' THEN ' (Archived)' WHEN status = 'inactive' THEN ' (Inactive)' ELSE '' END AS label FROM campus ORDER BY name, id`,
  );
  return result.rows;
}

export async function listAuditFeed(
  scope: Scope,
  query: AuditQuery,
  db: Executor = getDb(),
  exportAll = false,
): Promise<AuditFeedPage> {
  const campus = administrativeCampus(scope, sql`a.campus_id`, query.filters.campusId);
  if (query.filters.from && query.filters.to && query.filters.from > query.filters.to)
    throw new ValidationError("Start date must not follow end date.");
  const filters = [campus];
  if (query.filters.recentDays !== undefined && !query.filters.from && !query.filters.to)
    filters.push(sql`a.at >= now() - make_interval(days => ${query.filters.recentDays})`);
  const actor = sql`coalesce(u.name, CASE WHEN a.actor_user_id IS NOT NULL THEN 'Former user' WHEN a.actor_roles @> ARRAY['anonymous']::text[] THEN 'Anonymous' ELSE coalesce(a.actor_roles[1], 'System') END)`;
  if (query.filters.actor)
    filters.push(
      sql`(${actor} ILIKE ${`%${query.filters.actor}%`} OR a.actor_user_id::text = ${query.filters.actor})`,
    );
  if (query.filters.action) filters.push(sql`a.action = ${query.filters.action}`);
  if (query.filters.entity)
    filters.push(
      sql`(a.entity_type = ${query.filters.entity} OR a.entity_id = ${query.filters.entity})`,
    );
  if (query.filters.from)
    filters.push(sql`a.at >= ${`${query.filters.from}T00:00:00+05:30`}::timestamptz`);
  if (query.filters.to)
    filters.push(
      sql`a.at < ${`${query.filters.to}T00:00:00+05:30`}::timestamptz + interval '1 day'`,
    );
  const sort =
    query.sort.key === "action"
      ? sql`action`
      : query.sort.key === "entityType"
        ? sql`"entityType"`
        : sql`at`;
  const direction = query.sort.dir === "asc" ? sql`ASC` : sql`DESC`;
  const result = await db.execute<{ data: unknown }>(sql`
    WITH matching AS (SELECT a.id, a.at, a.actor_user_id AS "actorId", ${actor} AS actor,
      a.action, a.entity_type AS "entityType", a.entity_id AS "entityId", a.campus_id AS "campusId", c.name AS campus,
      a.before, a.after, a.meta, a.ip_hash AS "ipHash", a.user_agent AS "userAgent", a.request_id AS "requestId"
      FROM audit_log a LEFT JOIN "user" u ON u.id = a.actor_user_id LEFT JOIN campus c ON c.id = a.campus_id
      WHERE ${sql.join(filters, sql` AND `)})
    SELECT jsonb_build_object('total', (SELECT count(*) FROM matching), 'rows',
      coalesce((SELECT jsonb_agg(page) FROM (SELECT * FROM matching ORDER BY ${sort} ${direction}, id
        LIMIT ${exportAll ? MAX_SYNC_EXPORT_ROWS + 1 : query.pageSize} OFFSET ${exportAll ? 0 : (query.page - 1) * query.pageSize}) page), '[]'::jsonb)) AS data
  `);
  const parsed = z
    .object({ total: z.number().int(), rows: z.array(rawSchema) })
    .parse(result.rows[0]?.data);
  const subject = (row: RawAuditRow): string | undefined => {
    const afterId = record(row.after) ? (row.after.studentId ?? row.after.student_id) : undefined;
    const beforeId = record(row.before)
      ? (row.before.studentId ?? row.before.student_id)
      : undefined;
    const id =
      row.entityType === "student" || row.entityType === "student_profile"
        ? row.entityId
        : (afterId ?? beforeId);
    const parsedId = z.uuid().safeParse(id);
    return parsedId.success ? parsedId.data : undefined;
  };
  const ids = [...new Set(parsed.rows.map(subject).filter((id): id is string => id !== undefined))];
  const overrides =
    scope.audience === "super_admin" || ids.length === 0
      ? new Map<string, FieldOverrides>()
      : await getMemberFieldOverrides(ids, db);
  // Load HQ settings even for payloads without a student ID.
  const fallback =
    scope.audience === "super_admin"
      ? {}
      : {
          hqAudiences:
            overrides.values().next().value?.hqAudiences ?? (await getHqFieldAudiences(db)),
        };
  return {
    total: parsed.total,
    rows: parsed.rows.map((row) => ({
      id: row.id,
      at: row.at,
      actorId: row.actorId,
      actor: row.actor,
      action: row.action,
      entityType: row.entityType,
      entityId: row.entityId,
      campusId: row.campusId,
      campus: row.campus,
      ...projectAuditDiff(
        row.entityType,
        row.action,
        row.before,
        row.after,
        scope.audience,
        overrides.get(subject(row) ?? "") ?? fallback,
      ),
      ...(scope.audience === "super_admin"
        ? {
            metadata: z.json().parse(
              redact({
                meta: row.meta,
                ipHash: row.ipHash,
                userAgent: row.userAgent,
                requestId: row.requestId,
              }),
            ),
          }
        : {}),
    })),
  };
}
