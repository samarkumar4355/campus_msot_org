import { revalidateTag } from "next/cache";
import { headers } from "next/headers";

import {
  action,
  type ActionConfig,
  type ActionHandlerArgs,
  type ActionRuntimeDeps,
} from "@campus-msot/core/authz";
import { withLogContext, requestIdFor } from "@campus-msot/core/log";

import type { z } from "zod";

/**
 * Web-bound Server Action wrapper: binds Next.js `headers()` and `revalidateTag()` into
 * `@campus-msot/core/authz`'s `action()`.
 */
export function webAction<TSchema extends z.ZodType, TPolicyContext, TResult>(
  // NoInfer (as in core `action()`): TSchema comes from `zodSchema`, TPolicyContext from `policy`
  // and TResult from `handler`, never from the audit callbacks.
  config: ActionConfig<z.output<NoInfer<TSchema>>, TPolicyContext, NoInfer<TResult>>,
  zodSchema: TSchema,
  handler: (
    args: ActionHandlerArgs<z.output<NoInfer<TSchema>>, NoInfer<TPolicyContext>>,
  ) => Promise<TResult>,
  defaultDeps: ActionRuntimeDeps = {},
): (rawInput: unknown, overrideDeps?: ActionRuntimeDeps) => Promise<TResult> {
  const bound = action(config, zodSchema, handler, {
    revalidateTag,
    ...defaultDeps,
  });

  return async (rawInput: unknown, overrideDeps: ActionRuntimeDeps = {}) => {
    const reqHeaders = overrideDeps.headers ?? defaultDeps.headers ?? (await headers());
    const requestId = requestIdFor(reqHeaders.get("x-request-id"));
    return withLogContext(requestId, () =>
      bound(rawInput, { headers: reqHeaders, requestId, ...overrideDeps }),
    );
  };
}
