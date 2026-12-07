import { loadServerEnv } from "@campus-msot/config/env";

/**
 * The /dev gallery is reachable only when NODE_ENV !== "production" AND ENABLE_DEV_ROUTES=true
 * (Prompt 3.4). Two locks: this check, and the env loader, which refuses to start a production
 * server with ENABLE_DEV_ROUTES=true. Invalid configuration counts as disabled.
 */
export function devRoutesEnabled(env: Record<string, string | undefined> = process.env): boolean {
  if (env.NODE_ENV === "production") return false;
  try {
    return loadServerEnv(env).ENABLE_DEV_ROUTES;
  } catch {
    return false;
  }
}
