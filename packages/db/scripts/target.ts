import { loadServerEnv } from "@campus-msot/config/env";

import { describeDatabaseUrl } from "../src/url";

/**
 * Which database a `db:*` script acts on.
 *   default  DATABASE_URL / DATABASE_URL_MIGRATOR            (local: campus_msot_dev)
 *   --test   TEST_DATABASE_URL / TEST_DATABASE_URL_MIGRATOR  (local: campus_msot_test)
 * The root `.env` is loaded by `tsx --env-file-if-exists`; real environment variables win.
 */
export interface ScriptTarget {
  label: "dev" | "test";
  runtimeUrl: () => string;
  migratorUrl: () => string;
}

export function resolveTarget(argv: readonly string[] = process.argv.slice(2)): ScriptTarget {
  const unknown = argv.filter((arg) => arg !== "--test");
  if (unknown.length > 0) {
    throw new Error(`unknown argument(s): ${unknown.join(" ")} (only --test is supported)`);
  }
  const env = loadServerEnv();
  const test = argv.includes("--test");
  const pick = (name: keyof typeof env, value: unknown) => () => {
    if (typeof value !== "string") throw new Error(`${name} is not set (see .env.example)`);
    return value;
  };
  return test
    ? {
        label: "test",
        runtimeUrl: pick("TEST_DATABASE_URL", env.TEST_DATABASE_URL),
        migratorUrl: pick("TEST_DATABASE_URL_MIGRATOR", env.TEST_DATABASE_URL_MIGRATOR),
      }
    : {
        label: "dev",
        runtimeUrl: pick("DATABASE_URL", env.DATABASE_URL),
        migratorUrl: pick("DATABASE_URL_MIGRATOR", env.DATABASE_URL_MIGRATOR),
      };
}

/** Run a script body, print a one-line failure (no stack, no URL secrets) and set the exit code. */
export function runScript(name: string, body: () => Promise<void>): void {
  body().then(
    () => undefined,
    (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[${name}] FAILED: ${message}`);
      process.exitCode = 1;
    },
  );
}

export { describeDatabaseUrl };
