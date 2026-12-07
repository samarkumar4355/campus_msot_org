import { getDb, withTransaction, type Executor, type Transaction } from "@campus-msot/db";

import { writeAudit, type AuditRow, type WriteAuditInput } from "../audit";
import { FreshAuthRequiredError } from "../auth/fresh-auth";
import { requestIdFor, withLogContext } from "../log";
import {
  auditActorFromViewer,
  handlePolicyWithDs1Audit,
  parseStrictWithSchema,
  registerAction,
  type AuditSpec,
  type PolicyEvalContext,
} from "./action";
import { recordAuthzDenied, type RecordAuthzDeniedOptions } from "./audit-denied";
import {
  AuthzError,
  ForbiddenError,
  ProfileIncompleteError,
  UnauthenticatedError,
  ValidationError,
  toAuthzHttpStatus,
} from "./errors";
import { scopeFor } from "./scope";
import { getViewer } from "./viewer";

import type { Module, Viewer } from "./types";
import type { z } from "zod";

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export class UnsupportedMediaTypeError extends Error {
  override name = "UnsupportedMediaTypeError";
  readonly status = 415 as const;
}

export interface RoutePolicyEvalContext extends PolicyEvalContext {
  readonly request: Request;
}

export interface RouteHandlerConfig<TInput, TPolicyContext, TResult> {
  readonly key: string;
  readonly module: Module;
  readonly allowAnonymous?: boolean;
  /** Default `true` for non-public APIs: attaches `X-Robots-Tag: noindex, nofollow` and `Cache-Control: private, no-store`. */
  readonly privateCacheHeaders?: boolean;
  readonly policy: (
    viewer: Viewer,
    input: TInput,
    ctx: RoutePolicyEvalContext,
  ) => Promise<TPolicyContext> | TPolicyContext;
  readonly audit?: AuditSpec<TInput, TPolicyContext, TResult>;
}

export interface RouteHandlerArgs<TInput, TPolicyContext> {
  readonly request: Request;
  readonly viewer: Viewer;
  readonly input: TInput;
  readonly policy: TPolicyContext;
  readonly tx: Transaction;
}

export interface RouteHandlerDeps {
  readonly db?: Executor;
  readonly expectedOrigin?: string;
  readonly getViewer?: (request: Request) => Promise<Viewer>;
  readonly withTransaction?: <T>(fn: (tx: Transaction) => Promise<T>) => Promise<T>;
  readonly writeAudit?: (input: WriteAuditInput, tx: Executor) => Promise<AuditRow>;
  readonly recordAuthzDenied?: (
    input: Parameters<typeof recordAuthzDenied>[0],
    options?: RecordAuthzDeniedOptions,
  ) => Promise<boolean>;
}

function parseOriginHeader(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "null") return null;
  try {
    return new URL(trimmed).origin;
  } catch {
    return null;
  }
}

/**
 * Enforce same-origin `Origin` or `Referer` for state-changing HTTP methods (plan.md §10.5 CSRF).
 */
export function verifySameOriginRequest(request: Request, expectedOrigin?: string): void {
  const expected = new URL(expectedOrigin ?? request.url).origin;
  const originHeader = request.headers.get("origin");
  if (originHeader !== null) {
    const parsed = parseOriginHeader(originHeader);
    if (!parsed || parsed !== expected) {
      throw new ForbiddenError("Cross-origin request blocked.", "csrf_origin_mismatch");
    }
    return;
  }

  const refererHeader = request.headers.get("referer");
  if (refererHeader !== null) {
    const parsed = parseOriginHeader(refererHeader);
    if (!parsed || parsed !== expected) {
      throw new ForbiddenError("Cross-origin referer blocked.", "csrf_origin_mismatch");
    }
    return;
  }

  throw new ForbiddenError("Missing same-origin Origin or Referer header.", "csrf_missing_origin");
}

/** Require `application/json` content type on state-changing HTTP methods. */
export function verifyJsonContentType(request: Request): void {
  const raw = request.headers.get("content-type");
  const mediaType = raw?.split(";")[0]?.trim().toLowerCase();
  if (mediaType !== "application/json") {
    throw new UnsupportedMediaTypeError("Content-Type must be application/json.");
  }
}

function withPrivateHeaders(response: Response, privateHeaders: boolean): Response {
  if (!privateHeaders) return response;
  const headers = new Headers(response.headers);
  if (!headers.has("X-Robots-Tag")) {
    headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  if (!headers.has("Cache-Control")) {
    headers.set("Cache-Control", "private, no-store");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function errorJsonResponse(error: unknown, privateHeaders: boolean): Response {
  if (error instanceof FreshAuthRequiredError)
    return withPrivateHeaders(
      Response.json(
        {
          error: {
            code: "FRESH_AUTH_REQUIRED",
            message: error.message,
            maxAgeMin: error.maxAgeMin,
          },
        },
        { status: 403 },
      ),
      privateHeaders,
    );
  if (error instanceof UnsupportedMediaTypeError) {
    return withPrivateHeaders(
      Response.json(
        { error: { code: "UNSUPPORTED_MEDIA_TYPE", message: error.message } },
        { status: 415 },
      ),
      privateHeaders,
    );
  }
  if (error instanceof UnauthenticatedError) {
    // AC-PUB-06 / Phase 5 A6: anonymous calls to member APIs get 401 with an empty body.
    return withPrivateHeaders(new Response(null, { status: error.status }), privateHeaders);
  }
  if (error instanceof AuthzError) {
    return withPrivateHeaders(
      Response.json(
        {
          error: {
            code: error.code,
            message: error.message,
            ...(error instanceof ProfileIncompleteError ? { redirectTo: error.redirectTo } : {}),
            ...(error instanceof ValidationError ? { issues: error.issues } : {}),
          },
        },
        { status: error.status },
      ),
      privateHeaders,
    );
  }
  const status = toAuthzHttpStatus(error);
  if (status !== 500) {
    const message = error instanceof Error ? error.message : "Forbidden.";
    return withPrivateHeaders(
      Response.json({ error: { code: "FORBIDDEN", message } }, { status }),
      privateHeaders,
    );
  }
  throw error;
}

/**
 * Wrap an HTTP Route Handler with:
 * - CSRF same-origin `Origin` / `Referer` + `application/json` checks on state-changing methods;
 * - `getViewer()` authentication (401 with no data for anonymous on protected endpoints);
 * - strict Zod input parsing (`422` on extra/invalid fields);
 * - `policy(viewer, input)` with DS-1 `authz.denied` auditing;
 * - DB transaction + `writeAudit` for audited endpoints;
 * - `X-Robots-Tag: noindex, nofollow` & `Cache-Control: private, no-store` headers.
 */
export function routeHandler<TSchema extends z.ZodType, TPolicyContext, TResult extends Response>(
  config: RouteHandlerConfig<z.output<NoInfer<TSchema>>, TPolicyContext, NoInfer<TResult>>,
  zodSchema: TSchema,
  handler: (
    args: RouteHandlerArgs<z.output<NoInfer<TSchema>>, NoInfer<TPolicyContext>>,
  ) => Promise<TResult>,
  defaultDeps: RouteHandlerDeps = {},
): (request: Request, overrideDeps?: RouteHandlerDeps) => Promise<Response> {
  registerAction({
    key: config.key,
    module: config.module,
    audited: Boolean(config.audit),
    kind: "route",
    ...(config.audit
      ? { auditAction: config.audit.action, entityType: config.audit.entityType }
      : {}),
  });

  const privateHeaders = config.privateCacheHeaders ?? !config.allowAnonymous;

  const handle = async (
    request: Request,
    overrideDeps: RouteHandlerDeps = {},
    requestId = requestIdFor(request.headers.get("x-request-id")),
  ): Promise<Response> => {
    const deps = { ...defaultDeps, ...overrideDeps };
    const db = deps.db ?? getDb();
    const resolveViewer =
      deps.getViewer ?? ((req: Request) => getViewer({ headers: req.headers, db }));
    const runTx =
      deps.withTransaction ?? (<T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(db, fn));
    const auditWriter = deps.writeAudit ?? writeAudit;
    const deniedRecorder = deps.recordAuthzDenied ?? recordAuthzDenied;

    try {
      const method = request.method.toUpperCase();
      const isStateChanging = STATE_CHANGING_METHODS.has(method);
      if (isStateChanging) {
        verifySameOriginRequest(
          request,
          deps.expectedOrigin ??
            (process.env.NODE_ENV === "production" ? process.env.APP_BASE_URL : undefined),
        );
        verifyJsonContentType(request);
      }

      const viewer = await resolveViewer(request);
      if (!config.allowAnonymous && !viewer.authenticated) {
        throw new UnauthenticatedError();
      }

      let rawInput: unknown;
      if (isStateChanging) {
        try {
          rawInput = await request.json();
        } catch {
          throw new ValidationError("Request body must be valid JSON.");
        }
      } else {
        const url = new URL(request.url);
        rawInput = Object.fromEntries(url.searchParams.entries());
      }

      const parsedInput = parseStrictWithSchema(zodSchema, rawInput);

      const policyContext = await handlePolicyWithDs1Audit(
        viewer,
        parsedInput,
        {
          key: config.key,
          module: config.module,
          db,
          requestId,
          recordDenied: deniedRecorder,
        },
        () =>
          config.policy(viewer, parsedInput, {
            db,
            request,
            scopeFor: (module, intent, opts) => scopeFor(viewer, module, intent, { db, ...opts }),
          }),
      );

      const response = await handlePolicyWithDs1Audit(
        viewer,
        parsedInput,
        {
          key: config.key,
          module: config.module,
          db,
          requestId,
          recordDenied: deniedRecorder,
        },
        () =>
          runTx(async (tx) => {
            const outcome = await handler({
              request,
              viewer,
              input: parsedInput,
              policy: policyContext,
              tx,
            });

            if (config.audit) {
              const auditCtx = {
                viewer,
                input: parsedInput,
                policy: policyContext,
                result: outcome,
              };
              await auditWriter(
                {
                  actor: auditActorFromViewer(viewer),
                  action: config.audit.action,
                  entityType: config.audit.entityType,
                  entityId: config.audit.entityId?.(auditCtx) ?? null,
                  campusId: config.audit.campusId?.(auditCtx) ?? null,
                  before: config.audit.before?.(auditCtx),
                  after: config.audit.after?.(auditCtx),
                  meta: config.audit.meta?.(auditCtx),
                  requestId,
                },
                tx,
              );
            }

            return outcome;
          }),
      );

      return withPrivateHeaders(response, privateHeaders);
    } catch (error) {
      return errorJsonResponse(error, privateHeaders);
    }
  };
  return (request, deps) => {
    const requestId = requestIdFor(request.headers.get("x-request-id"));
    return withLogContext(requestId, () => handle(request, deps, requestId));
  };
}
