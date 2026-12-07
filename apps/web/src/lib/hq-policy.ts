import {
  can,
  ForbiddenError,
  UnauthenticatedError,
  type Action,
  type Module,
  type PolicyEvalContext,
  type ResourceRef,
  type Scope,
  type Viewer,
} from "@campus-msot/core/authz";

export interface HqPolicyContext {
  readonly scope: Scope;
  readonly actorUserId: string;
}

/**
 * Policy for HQ-only Server Actions (Phase 7): `can()` (Super Admin with TOTP; campus admins and
 * students are denied at layer 3/8) and then the global write Scope from `scopeFor()`. The HQ campus
 * selector never feeds this: the scope stays "all" (DS-5).
 */
export async function requireHqPolicy(
  viewer: Viewer,
  ctx: PolicyEvalContext,
  options: { action?: Action; module?: Module; resource?: ResourceRef } = {},
): Promise<HqPolicyContext> {
  const action = options.action ?? "tenancy:manage";
  const scopeModule = options.module ?? "tenancy";
  const decision = can(viewer, action, options.resource ?? {});
  if (!decision.allowed) {
    if (decision.reason === "unauthenticated") throw new UnauthenticatedError();
    throw new ForbiddenError(decision.message, decision.reason);
  }
  if (!viewer.authenticated) throw new UnauthenticatedError();
  const scope = await ctx.scopeFor(scopeModule, "write");
  return { scope, actorUserId: viewer.userId };
}

/** `policy` for `tenancy:manage` actions (typed, so `webAction` infers the policy context). */
export function hqTenancyPolicy(
  viewer: Viewer,
  _input: unknown,
  ctx: PolicyEvalContext,
): Promise<HqPolicyContext> {
  return requireHqPolicy(viewer, ctx);
}
