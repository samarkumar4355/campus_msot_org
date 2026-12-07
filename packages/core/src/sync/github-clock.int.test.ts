import { eq } from "drizzle-orm";
import { expect, it } from "vitest";

import { createDb, createPool, schema } from "@campus-msot/db";
import { testDatabaseUrls, testDb } from "@campus-msot/db/test-harness";

import { globallyLimitedGithubFetch } from "./github";

it("shares the 2.2-second GitHub budget across clients and reserves secondary-limit Retry-After", async () => {
  const db = testDb(),
    pool = createPool(testDatabaseUrls().runtime, { max: 2 });
  const starts: number[] = [];
  const fetcher: typeof fetch = () => {
    starts.push(performance.now());
    return Promise.resolve(new Response("{}"));
  };
  try {
    await db
      .delete(schema.providerRequestClock)
      .where(eq(schema.providerRequestClock.provider, "github"));
    await Promise.all([
      globallyLimitedGithubFetch(db, fetcher)("https://api.github.com/graphql"),
      globallyLimitedGithubFetch(createDb(pool), fetcher)("https://api.github.com/graphql"),
    ]);
    expect(starts).toHaveLength(2);
    expect(starts[1]! - starts[0]!).toBeGreaterThanOrEqual(2200);
    await globallyLimitedGithubFetch(db, () =>
      Promise.resolve(new Response("limited", { status: 403, headers: { "retry-after": "60" } })),
    )("https://api.github.com/graphql");
    const [clock] = await db
      .select()
      .from(schema.providerRequestClock)
      .where(eq(schema.providerRequestClock.provider, "github"));
    expect(clock!.lastStartedAt.getTime() - Date.now()).toBeGreaterThan(55000);
    await expect(
      globallyLimitedGithubFetch(db, fetcher)("https://api.github.com/graphql", {
        signal: AbortSignal.timeout(50),
      }),
    ).rejects.toBeInstanceOf(Error);
    expect(starts).toHaveLength(2);
  } finally {
    await db
      .delete(schema.providerRequestClock)
      .where(eq(schema.providerRequestClock.provider, "github"));
    await pool.end();
  }
});
