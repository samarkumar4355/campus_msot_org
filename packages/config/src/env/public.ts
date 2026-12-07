import { z } from "zod";

import { formatEnvError, type EnvSource } from "./errors";

/**
 * Browser-visible configuration. Next.js inlines `NEXT_PUBLIC_*` values into client bundles at
 * build time, so ONLY variables with that prefix may appear here, and never a secret.
 *
 * No public variables are needed yet. The schema exists so that client code has exactly one
 * place to read configuration from, and so the prefix rule is enforced by the type below.
 */
const publicShape = {} satisfies Record<`NEXT_PUBLIC_${string}`, z.ZodType>;

export const publicEnvSchema = z.object(publicShape);

export type PublicEnv = z.output<typeof publicEnvSchema>;

/**
 * Parse browser-visible configuration. Next.js only inlines `process.env.NEXT_PUBLIC_X` when it is
 * written out literally, so callers in client code must pass an object literal of those reads.
 */
export function loadPublicEnv(source: EnvSource): PublicEnv {
  const result = publicEnvSchema.safeParse(source);
  if (!result.success) throw formatEnvError("public", result.error, source);
  return result.data;
}
