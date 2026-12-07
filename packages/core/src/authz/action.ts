import { z } from "zod";

import { getDb, withTransaction, type Executor, type Transaction } from "@campus-msot/db";

import { writeAudit, type AuditActor, type AuditRow, type WriteAuditInput } from "../audit";
import { recordAuthzDenied, type RecordAuthzDeniedOptions } from "./audit-denied";
import { ForbiddenError, NotFoundError, UnauthenticatedError, ValidationError } from "./errors";
import { scopeFor, type Scope, type ScopeForOptions } from "./scope";
import { getViewer } from "./viewer";

import type { Module, ScopeIntent, Viewer } from "./types";

export interface RegisteredAction {
  readonly key: string;
  readonly module: Module;
  readonly audited: boolean;
  readonly kind: "action" | "route";
  readonly auditAction?: string;
  readonly entityType?: string;
}

const registryMap = new Map<string, RegisteredAction>();

export const ACTION_REGISTRY: ReadonlyMap<string, RegisteredAction> = registryMap;

export function registerAction(entry: RegisteredAction): void {
  const existing = registryMap.get(entry.key);
  if (
    existing &&
    (existing.module !== entry.module ||
      existing.audited !== entry.audited ||
      existing.kind !== entry.kind)
  ) {
    throw new Error(
      `Conflicting registration for action "${entry.key}": existing (${existing.module}, audited=${existing.audited}, kind=${existing.kind}) vs new (${entry.module}, audited=${entry.audited}, kind=${entry.kind})`,
    );
  }
  registryMap.set(entry.key, entry);
}

export function getRegisteredActions(): readonly RegisteredAction[] {
  return [...registryMap.values()];
}

export function getRegisteredAction(key: string): RegisteredAction | undefined {
  return registryMap.get(key);
}

/** Test-only helper for resetting custom test entries if needed. */
export function clearRegisteredActionsForTest(): void {
  registryMap.clear();
}

export function ensureStrictSchema<S extends z.ZodType>(schema: S): S {
  if (schema instanceof z.ZodObject) {
    return schema.strict() as unknown as S;
  }
  return schema;
}

export function parseStrictWithSchema<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const strictSchema = ensureStrictSchema(schema);
  const parsed = strictSchema.safeParse(input);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => ({
      path: issue.path.join(".") || "(root)",
      message: issue.message,
    }));
    throw new ValidationError("Validation failed.", issues);
  }
  return parsed.data;
}

export function auditActorFromViewer(viewer: Viewer): AuditActor {
  if (!viewer.authenticated) {
    return { kind: "anonymous" };
  }
  const roles = [
    ...viewer.grants.map((g) => (g.role === "campus_admin" ? `${g.role}:${g.title}` : g.role)),
    ...(viewer.student ? ["student"] : []),
  ];
  return { kind: "user", userId: viewer.userId, roles };
}

export interface PolicyEvalContext {
  readonly db: Executor;
  readonly scopeFor: (
    module: Module,
    intent: ScopeIntent,
    options?: Omit<ScopeForOptions, "db">,
  ) => Promise<Scope>;
}

export interface AuditSpec<TInput, TPolicyContext, TResult> {
  readonly action: string;
  readonly entityType: string;
  readonly entityId?: (args: {
    viewer: Viewer;
    input: TInput;
    policy: TPolicyContext;
    result: TResult;
  }) => string | null | undefined;
  readonly campusId?: (args: {
    viewer: Viewer;
    input: TInput;
    policy: TPolicyContext;
    result: TResult;
  }) => string | null | undefined;
  readonly before?: (args: {
    viewer: Viewer;
    input: TInput;
    policy: TPolicyContext;
    result: TResult;
  }) => unknown;
  readonly after?: (args: {
    viewer: Viewer;
    input: TInput;
    policy: TPolicyContext;
    result: TResult;
  }) => unknown;
  readonly meta?: (args: {
    viewer: Viewer;
    input: TInput;
    policy: TPolicyContext;
    result: TResult;
  }) => unknown;
}

export interface ActionConfig<TInput, TPolicyContext, TResult> {
  readonly key: string;
  readonly module: Module;
  readonly allowAnonymous?: boolean;
  readonly policy: (
    viewer: Viewer,
    input: TInput,
    ctx: PolicyEvalContext,
  ) => Promise<TPolicyContext> | TPolicyContext;
  readonly audit?: AuditSpec<TInput, NoInfer<TPolicyContext>, TResult>;
  readonly tags?:
    | readonly string[]
    | ((args: {
        viewer: Viewer;
        input: TInput;
        policy: NoInfer<TPolicyContext>;
        result: TResult;
      }) => readonly string[]);
}

export interface ActionHandlerArgs<TInput, TPolicyContext> {
  readonly viewer: Viewer;
  readonly input: TInput;
  readonly policy: TPolicyContext;
  readonly tx: Transaction;
  readonly headers?: Headers | null;
  readonly requestId?: string | null;
}

export interface ActionRuntimeDeps {
  readonly db?: Executor;
  readonly headers?: Headers | null;
  readonly requestId?: string | null;
  readonly getViewer?: () => Promise<Viewer>;
  readonly withTransaction?: <T>(fn: (tx: Transaction) => Promise<T>) => Promise<T>;
  readonly writeAudit?: (input: WriteAuditInput, tx: Executor) => Promise<AuditRow>;
  readonly recordAuthzDenied?: (
    input: Parameters<typeof recordAuthzDenied>[0],
    options?: RecordAuthzDeniedOptions,
  ) => Promise<boolean>;
  readonly revalidateTag?: (tag: string, profile: string | { expire?: number }) => void;
}

export function extractRequestedCampusId(input: unknown): string | null {
  if (!input || typeof input !== "object") return null;
  const candidate = (input as { campusId?: unknown }).campusId;
  return typeof candidate === "string" && candidate.trim() ? candidate : null;
}

export function assignedCampusIdFromViewer(viewer: Viewer): string | null {
  if (!viewer.authenticated) return null;
  const caGrant = viewer.grants.find((g) => g.role === "campus_admin");
  if (caGrant) return caGrant.campusId;
  return viewer.student?.campusId ?? null;
}

export async function handlePolicyWithDs1Audit<TPolicyContext>(
  viewer: Viewer,
  input: unknown,
  config: {
    readonly key: string;
    readonly module: Module;
    readonly db: Executor;
    readonly requestId?: string | null;
    readonly recordDenied: (
      input: Parameters<typeof recordAuthzDenied>[0],
      options?: RecordAuthzDeniedOptions,
    ) => Promise<boolean>;
  },
  runPolicy: () => Promise<TPolicyContext> | TPolicyContext,
): Promise<TPolicyContext> {
  try {
    return await runPolicy();
  } catch (error) {
    if (error instanceof ForbiddenError || error instanceof NotFoundError) {
      const target =
        input && typeof input === "object"
          ? Object.entries(input as Record<string, unknown>).find(
              ([key, value]) => /^(id|.*Id)$/.test(key) && typeof value === "string",
            )?.[1]
          : null;
      await config.recordDenied(
        {
          viewer,
          actionKey: config.key,
          module: config.module,
          assignedCampusId: assignedCampusIdFromViewer(viewer),
          requestedCampusId: extractRequestedCampusId(input),
          entityId: typeof target === "string" ? target : null,
          reason: error instanceof ForbiddenError ? (error.reason ?? "forbidden") : "not_found",
          detail: "Access denied.",
          requestId: config.requestId ?? null,
        },
        { db: config.db },
      );
    }
    throw error;
  }
}

/**
 * Wrap a Server Action with the mandatory §10.2 order:
 * 1. `getViewer`
 * 2. `schema.strict().parse`
 * 3. `policy(viewer, input)` (reloads target with `Scope`; records `authz.denied` on DS-1 violation)
 * 4. DB transaction
 * 5. `writeAudit` for audited actions
 * 6. `revalidateTag`
 *
 * Also registers the action metadata in `ACTION_REGISTRY` for the `authz.matrix.ts` harness.
 */
export function action<TSchema extends z.ZodType, TPolicyContext, TResult>(
  config: ActionConfig<z.output<NoInfer<TSchema>>, TPolicyContext, NoInfer<TResult>>,
  zodSchema: TSchema,
  handler: (
    args: ActionHandlerArgs<z.output<NoInfer<TSchema>>, NoInfer<TPolicyContext>>,
  ) => Promise<TResult>,
  defaultDeps: ActionRuntimeDeps = {},
): (rawInput: unknown, overrideDeps?: ActionRuntimeDeps) => Promise<TResult> {
  registerAction({
    key: config.key,
    module: config.module,
    audited: Boolean(config.audit),
    kind: "action",
    ...(config.audit
      ? { auditAction: config.audit.action, entityType: config.audit.entityType }
      : {}),
  });

  return async (rawInput: unknown, overrideDeps: ActionRuntimeDeps = {}): Promise<TResult> => {
    const deps = { ...defaultDeps, ...overrideDeps };
    const db = deps.db ?? getDb();
    const resolveViewer =
      deps.getViewer ??
      (() => getViewer({ ...(deps.headers ? { headers: deps.headers } : {}), db }));
    const runTx =
      deps.withTransaction ?? (<T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(db, fn));
    const auditWriter = deps.writeAudit ?? writeAudit;
    const deniedRecorder = deps.recordAuthzDenied ?? recordAuthzDenied;
    const tagRevalidator = deps.revalidateTag;

    // 1. Authenticate / resolve viewer
    const viewer = await resolveViewer();
    if (!config.allowAnonymous && !viewer.authenticated) {
      throw new UnauthenticatedError();
    }

    // 2. Strict schema validation (rejects client-supplied server-only fields)
    const parsedInput = parseStrictWithSchema(zodSchema, rawInput);

    // 3. Policy evaluation with Scope
    const policyContext = await handlePolicyWithDs1Audit(
      viewer,
      parsedInput,
      {
        key: config.key,
        module: config.module,
        db,
        requestId: deps.requestId ?? null,
        recordDenied: deniedRecorder,
      },
      () =>
        config.policy(viewer, parsedInput, {
          db,
          scopeFor: (module, intent, opts) => scopeFor(viewer, module, intent, { db, ...opts }),
        }),
    );

    // 4 & 5. Transaction + audited write
    const result = await handlePolicyWithDs1Audit(
      viewer,
      parsedInput,
      {
        key: config.key,
        module: config.module,
        db,
        requestId: deps.requestId ?? null,
        recordDenied: deniedRecorder,
      },
      () =>
        runTx(async (tx) => {
          const outcome = await handler({
            viewer,
            input: parsedInput,
            policy: policyContext,
            tx,
            headers: deps.headers ?? null,
            requestId: deps.requestId ?? null,
          });

          if (config.audit) {
            const auditCtx = { viewer, input: parsedInput, policy: policyContext, result: outcome };
            await auditWriter(
              {
                actor: auditActorFromViewer(viewer),
                action: config.audit.action,
                entityType: config.audit.entityType,
                entityId: config.audit.entityId?.(auditCtx) ?? null,
                campusId: config.audit.campusId?.(auditCtx) ?? assignedCampusIdFromViewer(viewer),
                before: config.audit.before?.(auditCtx),
                after: config.audit.after?.(auditCtx),
                meta: config.audit.meta?.(auditCtx),
                requestId: deps.requestId ?? null,
              },
              tx,
            );
          }

          return outcome;
        }),
    );

    // 6. Revalidate tags after transaction commits
    if (tagRevalidator && config.tags) {
      const tags =
        typeof config.tags === "function"
          ? config.tags({ viewer, input: parsedInput, policy: policyContext, result })
          : config.tags;
      for (const tag of tags) {
        tagRevalidator(tag, "max");
      }
    }

    return result;
  };
}
