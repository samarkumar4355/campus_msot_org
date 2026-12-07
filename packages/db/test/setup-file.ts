// Loaded into every integration test file (vitest.config.ts `setupFiles`).
import { afterAll, vi } from "vitest";

import { closeTestPools } from "./harness";

import type * as CodeforcesClient from "../../core/src/sync/codeforces-client";

// DEMO integration fixtures never call a public provider. Adapter contracts and the separately
// recorded live probe test the real HTTP path; individual validation tests override this mock.
vi.mock("../../core/src/sync/codeforces-client", async (importOriginal) => {
  const actual = await importOriginal<typeof CodeforcesClient>();
  return { ...actual, validateCodeforcesLink: vi.fn().mockResolvedValue("pending_first_sync") };
});

afterAll(async () => {
  await closeTestPools();
});
