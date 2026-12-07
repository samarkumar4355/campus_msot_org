import { setTimeout as delay } from "node:timers/promises";

import { sql } from "drizzle-orm";

import { getDb, schema, type Executor } from "@campus-msot/db";
import { CodeforcesAdapter } from "@campus-msot/integrations/codeforces";

import { createLogger } from "../log";

const httpLogger = createLogger({ name: "codeforces.http" });

/** Serialize the actual fetch starts across all web/worker processes, including retry attempts. */
export function globallyLimitedFetch(
  db: Executor,
  fetcher: typeof fetch = globalThis.fetch,
): typeof fetch {
  return async (url, init) =>
    db
      .transaction(async (tx) => {
        const signal = init?.signal ?? undefined;
        for (;;) {
          signal?.throwIfAborted();
          const lock = await tx.execute<{ locked: boolean }>(
            sql`select pg_try_advisory_xact_lock(119845, 114) as locked`,
          );
          if (lock.rows[0]?.locked) break;
          await delay(25, undefined, { signal });
        }
        const clock = await tx.execute<{ wait: number }>(
          sql`select greatest(0, 2100 - extract(epoch from (clock_timestamp() - last_started_at)) * 1000)::integer as wait from provider_request_clock where provider = 'codeforces'`,
        );
        const wait = clock.rows[0]?.wait ?? 0;
        if (wait > 0) await delay(wait, undefined, { signal });
        signal?.throwIfAborted();
        // A checkpoint after the response conservatively bounds its start. Use the DB clock so
        // independent machines cannot exceed the budget through clock skew. Failures count too.
        let outcome: { readonly response: Response } | { readonly error: unknown };
        try {
          outcome = { response: await fetcher(url, init) };
        } catch (error) {
          outcome = { error };
        }
        await tx
          .insert(schema.providerRequestClock)
          .values({ provider: "codeforces", lastStartedAt: sql`clock_timestamp()` })
          .onConflictDoUpdate({
            target: schema.providerRequestClock.provider,
            set: { lastStartedAt: sql`clock_timestamp()` },
          });
        return outcome;
      })
      .then((outcome) => {
        if ("error" in outcome) throw outcome.error;
        return outcome.response;
      });
}

export function runtimeCodeforcesAdapter(db: Executor = getDb()): CodeforcesAdapter {
  return new CodeforcesAdapter({ http: { fetch: globallyLimitedFetch(db), logger: httpLogger } });
}

export async function validateCodeforcesLink(
  handle: string,
): Promise<"valid" | "pending_first_sync" | "not_found"> {
  return runtimeCodeforcesAdapter().validateLive(handle);
}
