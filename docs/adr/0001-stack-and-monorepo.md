# ADR-0001: Stack and monorepo layout

- **Status:** Accepted
- **Date:** 2026-11-27
- **Refs:** plan.md §7.2, §7.4, §8.2; prompts.md Phase 1

## Context

The legacy app was two unrelated npm projects (a Next.js client and an Express/MongoDB server) with
client-side authorization. The new portal needs one language end to end, shared validation and
domain logic, a long-running background worker, and strict server-side boundaries. The team is small,
so operations must stay simple.

## Decision

- A **modular monolith in a pnpm 11 workspace**: `apps/web` (Next.js 16 App Router), `apps/worker`
  (background jobs), and `packages/{config,core,db,integrations}`.
- **TypeScript 6** in `strict` mode with `noUncheckedIndexedAccess`, shared through
  `packages/config/tsconfig.base.json`. TypeScript 7 is not used yet because typescript-eslint supports
  only `<6.1`.
- Workspace packages ship **TypeScript source** (no per-package build). Next.js (Turbopack) compiles
  them for the web app; the worker is bundled with esbuild for production and run with tsx in dev.
- **Tooling:** ESLint 9 flat config, run once from the root with a shared preset (typescript-eslint
  type-aware rules, import-x, eslint-config-next for `apps/web`). ESLint 10 is not used yet because
  eslint-config-next's React, jsx-a11y and import plugins do not support it. Prettier. Vitest (one
  root config with projects). Playwright.
- **No Turborepo**: `pnpm -r` fan-out is enough at this size (G10).
- **UI components live in `apps/web/src/components/ui`** rather than a separate `packages/ui`. plan.md
  §7.4 allows this. Only one app renders UI, so a package would add build and export overhead for no
  reuse. Revisit if a second UI consumer appears.

## Alternatives considered

- Separate services (web, API, worker): more deployment and contract overhead, no benefit at this scale.
- A single package: loses the enforced boundaries between domain logic, DB and integrations.
- Turborepo or Nx: caching is not needed yet; adds configuration and a dependency.
- `packages/ui` from day one: premature.

## Consequences

- One `pnpm install`, one lint pass, one test run for the whole repo.
- Packages are not publishable as-is (they export `.ts`); acceptable because they are private.
- The worker's production bundle inlines workspace code; third-party dependencies it imports must be
  declared in `apps/worker/package.json` so they resolve under pnpm's strict layout.
- Upgrading to TypeScript 7 and ESLint 10 is blocked on upstream support; recheck periodically.
