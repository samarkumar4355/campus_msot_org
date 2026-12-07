import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

// One .env at the repo root serves web, worker and tests. Variables that are already set
// (CI, the shell) are never overridden.
if (existsSync(".env")) process.loadEnvFile(".env");

/**
 * One Vitest run for the whole workspace (`pnpm test`; single file: `pnpm test path/to/x.test.ts`).
 *
 * Projects:
 * - unit: fast, no I/O. Files named `*.test.ts` under apps/* and packages/*.
 * - dom: React component tests (`*.test.tsx` in apps/web) in jsdom with Testing Library, jest-dom
 *   matchers and axe (setup: apps/web/test/setup-dom.ts).
 * - integration: `*.int.test.ts`, against the Supabase TEST project's campus_msot_test database
 *   (TEST_DATABASE_URL as campus_app; CI uses a Postgres service instead). The global setup
 *   migrates it once per run; tests isolate state with `withRollback` from
 *   `@campus-msot/db/test-harness`. Some also need Mailpit running (`mailpit`).
 * Playwright specs live in e2e/ and are never collected by Vitest.
 */
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          environment: "node",
          include: ["{apps,packages}/*/src/**/*.test.ts"],
          exclude: ["**/node_modules/**", "**/*.int.test.ts"],
        },
      },
      {
        resolve: {
          alias: [
            { find: /^@\//, replacement: fileURLToPath(new URL("apps/web/src/", import.meta.url)) },
          ],
        },
        test: {
          name: "dom",
          environment: "jsdom",
          include: ["apps/web/src/**/*.test.tsx"],
          exclude: ["**/node_modules/**"],
          setupFiles: ["apps/web/test/setup-dom.ts"],
        },
      },
      {
        resolve: {
          alias: [
            { find: /^@\//, replacement: fileURLToPath(new URL("apps/web/src/", import.meta.url)) },
          ],
        },
        test: {
          name: "integration",
          environment: "node",
          include: ["{apps,packages}/*/{src,test}/**/*.int.test.{ts,tsx}"],
          exclude: ["**/node_modules/**"],
          globalSetup: ["packages/db/test/global-setup.ts"],
          setupFiles: ["packages/db/test/setup-file.ts"],
          // Files share one database; run them one at a time so rollback-isolated tests never wait
          // on each other's row locks (e.g. two seeds upserting the same natural keys).
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
