import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";

import { getDb, schema, type Executor } from "@campus-msot/db";

import { requireFreshAuth } from "../auth";
import {
  action,
  can,
  ForbiddenError,
  NotFoundError,
  type PolicyEvalContext,
  type Scope,
  type Viewer,
} from "../authz";
import { transactionQueue } from "../jobs/client";
import { scoringConfigSchema, type ScoringConfig } from "./config";
import { previewScoringConfig } from "./preview-inputs";

export interface ScoringConfigVersionRow {
  readonly id: string;
  readonly version: number;
  readonly status: "draft" | "active" | "retired";
  readonly config: ScoringConfig;
  readonly note: string | null;
  readonly createdBy: string | null;
  readonly activatedBy: string | null;
  readonly activatedAt: Date | null;
  readonly createdAt: Date;
}

function project(row: typeof schema.scoringConfigVersion.$inferSelect): ScoringConfigVersionRow {
  const status = z.enum(["draft", "active", "retired"]).parse(row.status);
  return { ...row, status, config: scoringConfigSchema.parse(row.config) };
}

export async function listScoringConfigVersions(
  db: Executor = getDb(),
): Promise<readonly ScoringConfigVersionRow[]> {
  return (
    await db
      .select()
      .from(schema.scoringConfigVersion)
      .orderBy(desc(schema.scoringConfigVersion.version))
  ).map(project);
}
export async function getActiveScoringConfig(
  db: Executor = getDb(),
): Promise<ScoringConfigVersionRow> {
  const [row] = await db
    .select()
    .from(schema.scoringConfigVersion)
    .where(eq(schema.scoringConfigVersion.status, "active"));
  if (!row) throw new NotFoundError("No active scoring configuration.");
  return project(row);
}
export async function getScoringConfigVersion(
  id: string,
  db: Executor = getDb(),
): Promise<ScoringConfigVersionRow> {
  const [row] = await db
    .select()
    .from(schema.scoringConfigVersion)
    .where(eq(schema.scoringConfigVersion.id, id));
  if (!row) throw new NotFoundError("Scoring configuration not found.");
  return project(row);
}

async function readinessPolicy(viewer: Viewer, ctx: PolicyEvalContext): Promise<Scope> {
  const decision = can(viewer, "readiness:configure", {});
  if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
  if (!viewer.authenticated) throw new ForbiddenError("Sign in required.", "unauthenticated");
  requireFreshAuth(viewer.session, 15);
  return ctx.scopeFor("readiness", "write");
}

const note = z.string().trim().max(1000).nullable();
export const duplicateScoringConfigSchema = z.strictObject({ sourceId: z.uuid(), note });
export const saveScoringConfigDraftSchema = z.strictObject({
  id: z.uuid(),
  note,
  config: scoringConfigSchema,
});
export const activateScoringConfigSchema = z.strictObject({ id: z.uuid() });
export const previewScoringConfigSchema = z.strictObject({ config: scoringConfigSchema });
export const requestFullScoringPreviewSchema = z.strictObject({ id: z.uuid() });
export const scoringPreviewJobSchema = z.strictObject({ jobId: z.uuid() });
const previewResultSchema = z.strictObject({
  sampleSize: z.number().int().nonnegative(),
  distribution: z.record(z.string(), z.number().int().nonnegative()),
  movements: z.record(z.string(), z.number().int().nonnegative()),
});
export const getScoringPreviewJobAction = action(
  {
    key: "scoring.config_preview_status",
    module: "readiness",
    policy: (viewer, _input, ctx) => readinessPolicy(viewer, ctx),
  },
  scoringPreviewJobSchema,
  async ({ input, tx }) => {
    const rows = await tx.execute<{ state: string; output: unknown }>(sql`
      SELECT state, output FROM pgboss.job
      WHERE id = ${input.jobId} AND name = 'readiness.preview.all'
      LIMIT 1
    `);
    const job = rows.rows[0];
    if (!job) throw new NotFoundError("Scoring preview job not found.");
    return {
      state: job.state,
      result: job.state === "completed" ? previewResultSchema.parse(job.output) : null,
    };
  },
);
export const requestFullScoringPreviewAction = action(
  {
    key: "scoring.config_preview_all",
    module: "readiness",
    policy: (viewer, _input, ctx) => readinessPolicy(viewer, ctx),
  },
  requestFullScoringPreviewSchema,
  async ({ input, tx }) => {
    const candidate = await getScoringConfigVersion(input.id, tx);
    if (candidate.status !== "draft")
      throw new ForbiddenError("Preview requires a saved draft.", "role_forbidden");
    const jobId = await transactionQueue(tx).send("readiness.preview.all", {
      configVersionId: candidate.id,
    });
    if (!jobId) {
      const existing = await tx.execute<{ id: string }>(sql`
        SELECT id FROM pgboss.job WHERE name = 'readiness.preview.all'
          AND data->>'configVersionId' = ${candidate.id}
          AND state IN ('created', 'retry', 'active')
        ORDER BY created_on DESC LIMIT 1
      `);
      if (existing.rows[0]) return { jobId: existing.rows[0].id };
    }
    if (!jobId) throw new Error("Unable to enqueue full scoring preview.");
    return { jobId };
  },
);
export const previewScoringConfigAction = action(
  {
    key: "scoring.config_preview",
    module: "readiness",
    policy: (viewer, _input, ctx) => readinessPolicy(viewer, ctx),
  },
  previewScoringConfigSchema,
  async ({ input, tx }) =>
    previewScoringConfig(input.config, (await getActiveScoringConfig(tx)).config, 25, tx),
);

interface DuplicateResult {
  readonly id: string;
  readonly version: number;
  readonly sourceId: string;
}
export const duplicateScoringConfigAction = action<
  typeof duplicateScoringConfigSchema,
  Scope,
  DuplicateResult
>(
  {
    key: "scoring.config_duplicate",
    module: "readiness",
    policy: (viewer, _input, ctx) => readinessPolicy(viewer, ctx),
    audit: {
      action: "scoring.config_duplicate",
      entityType: "scoring_config_version",
      entityId: ({ input }) => input.sourceId,
    },
  },
  duplicateScoringConfigSchema,
  async ({ input, tx, viewer }) => {
    if (!viewer.authenticated) throw new ForbiddenError("Sign in required.", "unauthenticated");
    const source = await getScoringConfigVersion(input.sourceId, tx);
    const versions = await tx
      .select({ version: schema.scoringConfigVersion.version })
      .from(schema.scoringConfigVersion)
      .orderBy(desc(schema.scoringConfigVersion.version))
      .for("update");
    const version = (versions[0]?.version ?? 0) + 1;
    const [created] = await tx
      .insert(schema.scoringConfigVersion)
      .values({
        version,
        status: "draft",
        config: source.config,
        note: input.note,
        createdBy: viewer.userId,
      })
      .returning();
    if (!created) throw new Error("Unable to create scoring configuration draft.");
    return { id: created.id, version, sourceId: source.id };
  },
);

export const saveScoringConfigDraftAction = action(
  {
    key: "scoring.config_save",
    module: "readiness",
    policy: (viewer, _input, ctx) => readinessPolicy(viewer, ctx),
    audit: {
      action: "scoring.config_save",
      entityType: "scoring_config_version",
      entityId: ({ input }) => input.id,
    },
  },
  saveScoringConfigDraftSchema,
  async ({ input, tx }) => {
    const before = await getScoringConfigVersion(input.id, tx);
    if (before.status !== "draft")
      throw new ForbiddenError("Only draft configurations can be edited.", "role_forbidden");
    const [after] = await tx
      .update(schema.scoringConfigVersion)
      .set({ config: input.config, note: input.note, updatedAt: new Date() })
      .where(
        and(
          eq(schema.scoringConfigVersion.id, input.id),
          eq(schema.scoringConfigVersion.status, "draft"),
        ),
      )
      .returning();
    if (!after) throw new NotFoundError("Draft scoring configuration not found.");
    return {
      before: { config: before.config, note: before.note },
      after: { config: scoringConfigSchema.parse(after.config), note: after.note },
    };
  },
);

interface ActivationResult {
  readonly before: { readonly id: string; readonly version: number; readonly status: "active" };
  readonly after: { readonly id: string; readonly version: number; readonly status: "active" };
}
export const activateScoringConfigAction = action<
  typeof activateScoringConfigSchema,
  Scope,
  ActivationResult
>(
  {
    key: "scoring.config_activate",
    module: "readiness",
    policy: (viewer, _input, ctx) => readinessPolicy(viewer, ctx),
    audit: {
      action: "scoring.config_activate",
      entityType: "scoring_config_version",
      entityId: ({ input }) => input.id,
      before: ({ result }) => result.before,
      after: ({ result }) => result.after,
    },
  },
  activateScoringConfigSchema,
  async ({ input, tx, viewer }) => {
    if (!viewer.authenticated) throw new ForbiddenError("Sign in required.", "unauthenticated");
    const candidate = await getScoringConfigVersion(input.id, tx);
    if (candidate.status !== "draft")
      throw new ForbiddenError("Only draft configurations can be activated.", "role_forbidden");
    await tx
      .select()
      .from(schema.scoringConfigVersion)
      .where(eq(schema.scoringConfigVersion.status, "active"))
      .for("update");
    const active = await getActiveScoringConfig(tx);
    await tx
      .update(schema.scoringConfigVersion)
      .set({ status: "retired", updatedAt: new Date() })
      .where(eq(schema.scoringConfigVersion.id, active.id));
    const [after] = await tx
      .update(schema.scoringConfigVersion)
      .set({
        status: "active",
        activatedBy: viewer.userId,
        activatedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.scoringConfigVersion.id, candidate.id),
          eq(schema.scoringConfigVersion.status, "draft"),
        ),
      )
      .returning();
    if (!after) throw new NotFoundError("Draft scoring configuration not found.");
    const jobId = await transactionQueue(tx).send(
      "readiness.recompute.all",
      { configVersionId: after.id },
      { singletonKey: "rdy:all" },
    );
    if (!jobId) throw new Error("Unable to enqueue readiness recomputation.");
    return {
      before: { id: active.id, version: active.version, status: "active" as const },
      after: { id: after.id, version: after.version, status: "active" as const },
    };
  },
);
