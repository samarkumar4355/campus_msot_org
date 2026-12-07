# Project Handoff: Campus MSOT (Interview Practice in progress)

**Date:** 2026-12-07 (Asia/Kolkata)
**Verdict:** **Phases 1–24 PASS; Phase 25 remains BLOCKED; Interview Practice initial slice is in progress.** The previous Phase 25 audit evidence is historical and does not include this slice. No image publication, staging/production deployment, or non-local DB operation has been performed.

Branch `feature/interview-practice-preview` includes `origin/main` at `573fdc6`; PR #3 remains open.
The Products routes/schema are retained, and Interview Practice is migration `0044_big_prism.sql`
after `0043_products`. Recovery stashes remain retained.

## Post-merge change: campus manager roles (2026-12-07, branch `campus-roles`)

Built the planned follow-ups, except fees/phone privacy, which the owner dropped (presidents, as
staff, see and edit phone; fees are unchanged).

- **Campus manager (Tech Club president) runs the campus.** Presidents are now staff
  (`campus_admin_staff`). They enter SGPA for their own campus (grid and CSV import at
  `/admin/academics`). Other campuses get 404 and HQ gets 403.
- **HQ is view-only.** HQ reads everything. It keeps campus and campus-manager account management,
  settings, readiness rules and student transfers. The HQ create pages for students, imports,
  events, clubs and opportunities are removed, along with HQ-side edit and student actions; HQ
  detail pages show a read-only record. All-campus events and opportunities can no longer be
  created; existing ones remain.
- **No approval steps.** Work and manual stats publish at once. The verification queue, review and
  correction actions are removed.
- **Leaderboards cover every campus** for every student, with a "My campus" filter. The
  `leaderboard.studentScope` setting is gone.
- **President blogs** (`/campus-blogs`, `/admin/blogs`, alongside community blogs at `/blogs`) and a
  **weekly presidents' meeting page** (`/admin/meetings`, read-only `/hq/meetings`). Only the campus
  that added a meeting entry can edit it.
- **President handover** at `/admin/team`: the president gives access to an activated student on
  their campus and can remove access. They cannot remove themselves or the last holder. Fresh
  sign-in is required.
- Migrations `0041_blog_posts` (`blog_post`) and `0042_campus_manager_roles` (`campus_blog_post`,
  `presidents_meeting`, `presidents_meeting_campus_idx`).

## Post-merge change: no Docker, Supabase + Vercel (2026-12-07, ADR-0009)

Docker is removed for developers and users. Deleted: both compose files, `.dockerignore`, both
Dockerfiles, `infra/`, `docs/production-local.md`, `scripts/backup/*`, `scripts/release/*`,
`.github/workflows/release.yml` and the worker's Docker-only `standalone.mjs`. Database and file
storage are Supabase only: one project per environment, each with an app database owned by
`campus_owner` (`campus_msot_dev`, `campus_msot_test`), created by
`packages/db/setup/roles-and-database.sql`. New env: `DB_RESET_ALLOWED_PROJECTS` (dev/test project
refs the reset guard accepts; refused in production), `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`.
New server-only helper `@campus-msot/core/storage` (`@supabase/supabase-js`). Web hosting is Vercel;
the worker stays a plain Node process with its host still to be chosen. Development email uses
native Mailpit. CI keeps throwaway Postgres/Mailpit service containers and drops image builds and
backup-script checks. `pnpm perf` runs k6 natively. Setup: `docs/setup/supabase.md`,
`docs/setup/vercel.md`. Open items: ADR-0009.

## Post-merge change: SGPA only (2026-12-07, merge of PR #1)

Campus MSOT now keeps **SGPA per semester as the only academic mark**. Removed: 10th/12th %, CGPA,
active backlogs, attendance, MST/UT internals and the whole assessments module (tables, imports,
grids, exports, routes, authz rows). Migration `0040_sgpa_only` drops `academic_profile`,
`internal_assessment`, `assessment_type`, `assessment_score` and the `cs_fundamentals` /
`communication_aptitude` readiness columns, and rewrites stored scoring configs. Readiness now has
5 areas: academics 20 (average SGPA / 10), DSA 30, projects & GitHub 25, open source 15,
hackathons 10.

Checks on 2026-12-07: format, lint, typecheck, unit + DOM tests (974 passed) and build PASS.
**Not run** (no Docker on the merge machine): integration (`*.int.test.ts`) and Playwright e2e.
Run `pnpm test && pnpm e2e` (Supabase dev/test projects + `mailpit`) before deploying.

Planned follow-ups: built in "campus manager roles" above (fees/phone privacy dropped).

## Upstream pull and reconciliation (2026-12-07)

`main` was fast-forwarded from `85cadb8` to `7443518`, including the campus-manager/no-approval
updates and the Supabase + Vercel, no-Docker setup. Local Interview Practice previews were reapplied.
The upstream `0042_campus_manager_roles` migration is retained; the practice migration was regenerated
as `0044_big_prism.sql` after Products migration `0043_products`. The pre-pull work is also retained
in `stash@{0}` as a recovery copy.

## 1. Architecture summary

pnpm TypeScript (`strict`) monorepo targeting Node `>=22.13` and PostgreSQL `>=16` (local/CI PostgreSQL `17`):

- **`apps/web`** — Next.js `16.4.6` App Router + React `19.3.1` + Tailwind v4 + Radix UI. Public practice pages show the catalogue, track/topic previews, and question/roadmap indexes. Production hosting is Vercel (ADR-0009); health endpoints include `/api/health` and DB-checked `/api/ready`.
- **`apps/worker`** — Standalone `pg-boss` worker bundled via `esbuild` and run as a plain Node process (`pnpm -F worker start`); its hosting provider remains an open ADR-0009 item. It handles notifications, Codeforces/GitHub sync, readiness recomputation and snapshots, PDF exports, and daily maintenance purges.
- **`packages/db`** — Drizzle/PostgreSQL schema across identity, students, SGPA, work, integrations, readiness, opportunities, events, blogs, exports, notifications, operations, and Interview Practice. Migration history includes `0039_session_token_digests`, `0040_sgpa_only`, `0041_blog_posts`, `0042_campus_manager_roles`, and the local practice migration being renumbered to `0043`. Development database and file storage use Supabase; the guarded local reset accepts configured dev/test project refs. Runtime `campus_app` has no DDL rights and cannot mutate `audit_log`.
- **`packages/core`** — Domain logic and Data Access Layer (`dal/`), Better Auth integration (`auth/`), RBAC/ABAC authorization (`authz/`: `getViewer`, `can`, `scopeFor`, branded `Scope`, `action()`, `route-handler.ts`, `route-manifest.ts`, `audit-denied.ts`, field projectors), readiness scoring engine (`scoring/`), CSV/PDF export registry (`exports/`, 46 `ListDefinition`s + subject own-data export), dry-run/transactional CSV imports (`imports/`), structured pino logging with request-ID correlation and PII redaction (`log/`), and Sentry scrubbing (`observability/`).
- **`packages/integrations`** — Provider adapter contracts (`adapters/`, `data-state.ts`, `sync/`), public-API Codeforces client + canary, and GitHub OAuth/sync client. LeetCode/CodeChef/GFG/HackerRank default to manual-verified mode.
- **`packages/config`** — Shared ESLint, Prettier, `tsconfig.base.json`, and strict Zod env validation (`loadServerEnv` / `loadPublicEnv`, failing with missing variable names only).

## 2. Operations, architecture, and QA docs index

### Operations runbooks (`docs/ops/`)

- [`docs/ops/deploy.md`](docs/ops/deploy.md) — Vercel release, separate migration step (`release-migrate.ts`), migration `0039` constraints, and rollback procedure.
- [`docs/ops/restore.md`](docs/ops/restore.md) — Supabase backups/PITR configuration to confirm, and recovery steps (RTO `4 h` / RPO `15 min` pending owner confirmation).
- [`docs/ops/incident-response.md`](docs/ops/incident-response.md) — Triage, containment, severity escalation, and required OQ-14 operator contacts.
- [`docs/ops/platform-api-breakage.md`](docs/ops/platform-api-breakage.md) — Inspecting `/hq/jobs`, preserving last-known-good metrics/freshness on Codeforces/GitHub outages, and manual-mode handling.
- [`docs/ops/credential-rotation.md`](docs/ops/credential-rotation.md) — Inventory and rotation procedures for `BETTER_AUTH_SECRET`, DB, SMTP, GitHub, and Sentry credentials (noting no automatic MFA rekey tool).
- [`docs/ops/bulk-import-mistakes.md`](docs/ops/bulk-import-mistakes.md) — Containing bad roster/academic/assessment imports using import job IDs and audit trails.
- [`docs/ops/start-of-term.md`](docs/ops/start-of-term.md) — Term rollover checklist: pre-term recovery point, academic structure/year map, roster imports, and domain verification.

### Automation, local production, ADRs, and QA

- **CI/CD & setup:** [`.github/workflows/ci.yml`](.github/workflows/ci.yml) (checks, tests, E2E with throwaway Postgres/Mailpit services), [`packages/db/setup/roles-and-database.sql`](packages/db/setup/roles-and-database.sql), [`docs/setup/supabase.md`](docs/setup/supabase.md), [`docs/setup/vercel.md`](docs/setup/vercel.md). The image builds, release workflow, rollout and backup scripts were removed with Docker (ADR-0009).
- **Architecture Decision Records (`docs/adr/`):** [`0001`](docs/adr/0001-stack-and-monorepo.md) stack/monorepo, [`0002`](docs/adr/0002-postgresql-and-drizzle.md) PostgreSQL/Drizzle, [`0003`](docs/adr/0003-better-auth-and-db-sessions.md) Better Auth/DB sessions, [`0004`](docs/adr/0004-pg-boss-worker.md) pg-boss worker, [`0005`](docs/adr/0005-integration-policy.md) integration policy, [`0006`](docs/adr/0006-interview-practice-boundary.md) Interview Practice boundary, [`0007`](docs/adr/0007-postgresql-row-level-security.md) deferred PostgreSQL RLS, [`0008`](docs/adr/0008-audit-hash-chain.md) deferred optional audit hash-chain, [`0009`](docs/adr/0009-supabase-vercel-no-docker.md) Supabase + Vercel, no Docker.
- **QA & final reports:** [`docs/qa/keyboard.md`](docs/qa/keyboard.md), [`docs/reports/phase-25-prompt-25.5.md`](docs/reports/phase-25-prompt-25.5.md), [`docs/reports/phase-25-final-audit.json`](docs/reports/phase-25-final-audit.json), [`docs/reports/phase-25-acceptance.json`](docs/reports/phase-25-acceptance.json), [`docs/reports/phase-25-restore-drill.json`](docs/reports/phase-25-restore-drill.json).

## 3. Deferred roadmap pointers (unimplemented in current build)

- **Interview Practice (`prompts.md` §12; `plan.md` §11.14–§11.15):** Milestones **IP-1 through IP-8** remain incomplete. The current slice provides `/practice`, six track outlines at `/practice/[category]`, 18 topic previews at `/practice/[category]/[topic]`, and index previews at `/practice/questions` and `/practice/roadmaps`. No published questions, roadmap steps, progress, CMS, IDE, or runner exists. `/ide`, `/mock-tests`, `/contests`, and `/learn` paths remain reserved redirects. See [`IMPLEMENTATION_STATUS.md`](IMPLEMENTATION_STATUS.md) and [`ADR-0006`](docs/adr/0006-interview-practice-boundary.md).
- **Automated Opportunity Ingestion (`prompts.md` §13; `plan.md` §11.6):** Milestones **OI-1 through OI-5** (Adzuna India API, ATS boards/RSS, deduplication/moderation queue, partner feeds). `opportunity_source` and `opportunity_candidate` tables are uncreated; manual opportunity CRUD and auto-archive are implemented and verified.
- **Conditional Adapters (`prompts.md` §13 & §14 OQ-06):** Automated LeetCode/CodeChef adapters remain deferred behind explicit owner/legal policy approval.
- **Retained Security/Architecture Debt:** Deferred PostgreSQL RLS ([`ADR-0007`](docs/adr/0007-postgresql-row-level-security.md)) and optional audit log hash-chain ([`ADR-0008`](docs/adr/0008-audit-hash-chain.md)).

## 4. Blocking owner inputs and launch prerequisites

Phase 25 cannot be marked `PASS` until the owner provides and verifies:

1. **OQ-15** — Partly answered by ADR-0009 (Vercel + Supabase). Still open: region, budget/plan, PITR, worker host (`P25-AC-2`, `P25-AC-5`, `G-16`).
2. **OQ-22** — Production SMTP/provider credentials in secret storage, verified sender, SPF/DKIM/DMARC DNS records, and institutional delivery test.
3. **OQ-01** — Approved production student/staff email domain allowlists and production application domain/TLS configuration.
4. **OQ-24** — Approved privacy, terms, help/about, consent, retention, and alumni-policy copy to replace the four draft banners (`P25-AC-4`).
5. **`SENTRY_DSN`** — Production `SENTRY_DSN` plus build-only `SENTRY_ORG` / `SENTRY_PROJECT` / `SENTRY_AUTH_TOKEN` in the deployment secret store; live symbolication, uptime monitors, and alert verification (`P25-AC-1`).
6. **OQ-14** — Named operations/on-call, backup/restore, and snapshot-schedule owners; confirmed RTO `4 h` / RPO `15 min` rehearsed at scale (`G-16`); signed desktop/390 px NVDA/VoiceOver human accessibility acceptance (`G-14`); external pen-test; and HQ/admin/student pilot UAT (`P25-AC-6`).
7. **OQ-16, OQ-02 & OQ-03** — Legacy MongoDB disposition; approved official campus names, activation policy, academic year map, production rosters, HQ TOTP bootstrap, reviewed staff grants, and HQ approval of scoring v1 and OSS policy.

## 5. Local verification commands

```sh
mailpit &   # native; .env points at the Supabase dev/test projects (docs/setup/supabase.md)
pnpm db:reset:local && pnpm db:migrate && pnpm db:seed:prod-bootstrap && pnpm db:seed:dev
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm test:authz
pnpm e2e
```

## Current resume point (2026-12-07)

The owner authorized incremental local Interview Practice work despite the original deferral.
Phase 25 remains `BLOCKED`; this is not launch approval. The public catalogue, category/topic
outlines, and question/roadmap index previews are implemented. The draft-safe schema and rights
policy are in generated migration `0044_big_prism.sql`, after upstream `0043_products`.
Migration `0044_big_prism.sql` is not applied; CMS/API workflows and public published-only reads are not built.
Anonymous field projections exclude every database-backed practice topic and content version,
including topics marked published; public previews use static catalogue data.

The navy/blue/white Practice UI refresh is verified: format, lint, typecheck, and 80 unit/DOM test
files (971 tests) pass. All 27 Practice routes returned HTTP 200 in the integrated browser; selected
pages have no horizontal overflow at 320, 390, 768, 1024, or 1440 px. All 12 track-card photos
loaded with decorative alt text. The first question-bank cover is eager-loaded with sizes matched to
its two-column layout; other covers stay lazy. A fresh question-bank reload showed no image preload
or LCP warnings; an existing Next.js font-preload warning appeared in an earlier browser check. No
browser page errors were observed. `pnpm test` stopped in Vitest global setup because test-database
migration could not create the `drizzle` schema; database integration tests and the full Playwright
E2E suite remain unrun. Production build is blocked by sandbox port-binding denial. No Supabase or
other non-local database was accessed.
The focused authz projector test passes (20 tests); `pnpm test:authz` also stops at the unavailable
test-database migration, before collecting integration tests.

Owner decisions recorded in `prompts.md` §3: author only original unpublished drafts pending owner
rights review; anonymous mock-test tokens last 7 days and attempt rows purge after 30 days; use
browser-only JavaScript/TypeScript/Python execution with no server judge; create original accessible
diagrams from `plan.md`; disable public leaderboards and promotions (promotions require recorded
ownership and speaker consent); and keep practice scores separate from campus readiness. CMS access
remains unresolved: `practice:manage` permits Super Admin and `content_editor`; wait for owner
confirmation before granting access or exposing CMS workflows.

Next: configure a disposable Supabase dev/test project as documented in `docs/setup/supabase.md`,
then apply and verify migration `0043`. Implement the owner-approved CMS access policy with edit-time
rights-review invalidation and published-only public reads. Then build question/roadmap content,
mock-test retention, and the isolated browser-only IDE. Contests must remain quiz-only; do not add
server execution, public leaderboards, promotions, or readiness integration. See `prompts.md` §12 and
`IMPLEMENTATION_STATUS.md` for the staged roadmap and blockers.
