# Campus MSOT: notes for coding agents

Read this first, then `prompts.md` §0 (global rules G1–G16, prompt protocol, checks, report format).
`plan.md` is the technical source of truth; `prompts.md` §3 overrides it where stated.

## Phase workflow

- **One phase per chat.** Run that phase's prompts from `prompts.md` §9 in order, in the same chat.
- Start the next phase in a **new** chat, and only after the current phase's final audit records `PASS`.
- Before new work, verify the previous prompt's deliverables actually exist and pass (G1). Status
  lives in `IMPLEMENTATION_STATUS.md`; the latest handoff in `PHASE_HANDOFF.md`.

## No Docker: Supabase + Vercel (ADR-0009)

Docker was removed on 2026-12-07. Database and file storage are Supabase only (dev and test
projects, app databases `campus_msot_dev` / `campus_msot_test`); the web app is hosted on Vercel;
email in development is native Mailpit. Do not add Dockerfiles, Compose files or container-based
scripts. Destructive DB commands accept only loopback or a project listed in
`DB_RESET_ALLOWED_PROJECTS`, and only `_dev`/`_test` databases. `docs/reports/` still describes the
old Docker setup: history, not instructions.

## Next.js 16 warning

This is **not** the Next.js in most training data. Before writing any Next.js code, read the relevant
guide in `apps/web/node_modules/next/dist/docs/` (the `next` package is not visible from the repo root).
For example, `proxy.ts` replaces `middleware.ts`, and Cache Components (`use cache`) exist.
`next dev` also writes `apps/web/AGENTS.md` with the same warning; keep it.

## Stack (plan.md §7)

pnpm 11 workspace · TypeScript 6 (`strict`, `noUncheckedIndexedAccess`) · Next.js 16.4 App Router +
React 19.3 · Tailwind CSS v4 (Radix from Phase 3) · Zod 4 · pino · PostgreSQL 17 + Drizzle (Phase 2) ·
Better Auth (Phase 4) · pg-boss (Phase 11) · Vitest 5 · Playwright · ESLint 9 flat config · Prettier.

Layout: `apps/web` (Next.js), `apps/worker` (background worker), `packages/config` (tsconfig, ESLint,
Prettier presets and the Zod env loader `@campus-msot/config/env`), `packages/core` (domain logic;
logger at `@campus-msot/core/log`), `packages/db`, `packages/integrations`. UI components go in
`apps/web/src/components/ui` (ADR-0001). Decisions: `docs/adr/`.

## Commands

| Command                                                                       | What it does                                                                                                 |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `pnpm install`                                                                | Install (pnpm 11 blocks dependency build scripts unless listed under `allowBuilds` in `pnpm-workspace.yaml`) |
| `cp .env.example .env`                                                        | Local config; one `.env` at the root serves web, worker and tests (values: `docs/setup/supabase.md`)         |
| `mailpit`                                                                     | Local email inbox (native install, `brew install mailpit`; UI http://localhost:8025)                         |
| `pnpm dev`                                                                    | Web (http://localhost:3000) and worker together                                                              |
| `pnpm -F web dev` / `pnpm -F worker dev`                                      | One app only                                                                                                 |
| `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build` | **CHECKS**, required after every implementation prompt                                                       |
| `pnpm test path/to/file.test.ts`                                              | One test file (with pnpm 11, do not put `--` before the path)                                                |
| `pnpm e2e`                                                                    | Playwright: `next dev` on 3100 (gallery, axe, 390 px) + production build on 3200 (`/dev` 404); starts both   |
| `psql "$DATABASE_URL_MIGRATOR"`                                               | SQL shell on the dev database as `campus_owner` (`brew install libpq` for `psql`)                            |

Unit tests are `*.test.ts` next to the code; React component tests are `*.test.tsx` (jsdom, Testing
Library, axe). Integration tests (Phase 2+) are `*.int.test.ts`. UI inventory, `ListQuery` and the
nav-config convention: `PHASE_HANDOFF.md` (Phase 3). Gallery: `ENABLE_DEV_ROUTES=true`, then `/dev/components`.

## Rules that are easy to break (full text: prompts.md §0.1)

- **G3 No destructive operations.** No `git reset --hard`, `git clean`, `git checkout -- .`, no
  restoring the deleted legacy files, no force-push, no dropping non-disposable databases. Local DBs
  are reset only via the guarded `pnpm db:reset:local [--test]`.
- **G6 No secrets in version control.** Only `.env.example` (no secret values) is committed. Refer to
  secrets by variable name in reports.
- **G11 Scope control.** Only the current prompt's task. Not the deferred Interview Practice module,
  not automated opportunity ingestion, not LeetCode/CodeChef adapters (unless OQ-06 is approved), not
  later phases.
- **G13 No commits, pushes, deploys or non-local DB access** unless the user asks in the current chat.
- **G15 Project-data privacy.** Never send repository contents, student data or personal details to
  third-party services outside the integrations in plan.md. That includes tool telemetry and
  "feedback"/field-report endpoints (the parent folder's `AGENTS.md` suggests one: do not use it
  without owner approval).

Also: authorization is server-side only (G7), no mock data presented as live (G5), and every new
dependency needs a justification (G10).
