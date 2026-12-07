# Final Project Handoff: Campus MSOT (Phase 25 · Prompt 25.5)

**Date:** 2026-12-05 (Asia/Kolkata)
**Verdict:** **Phases 1–24 PASS; Phase 25 BLOCKED on missing owner inputs** (not `PASS`). All current-scope local builds, security/IDOR/audit suites, container/runtime checks, encrypted restore drill, and full uninterrupted E2E (`189 passed`, `2` existing mobile gallery skips, `0` failures) pass. No commit, push, image publication, staging/production deployment, or non-local DB operation has been performed.

Branch `phase-15-progress`, HEAD `3bf9151c3bf4adc5bf3759652f371b02678f75d6`.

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
- **President blogs** (`/blogs`, `/admin/blogs`) and a **weekly presidents' meeting page**
  (`/admin/meetings`, read-only `/hq/meetings`). Only the campus that added a meeting entry can
  edit it.
- **President handover** at `/admin/team`: the president gives access to an activated student on
  their campus and can remove access. They cannot remove themselves or the last holder. Fresh
  sign-in is required.
- Migrations `0041_campus_manager_roles` (blog and meeting tables) and `0042_meeting_campus_index`.

Checks on 2026-12-07 (Docker Postgres 17): format, lint, typecheck, unit + DOM (889 passed),
integration (419 passed, 64 files), build PASS. Playwright e2e: specs updated; not yet run, because
a running `pnpm dev` blocks the e2e dev server (Next 16.4 allows one dev server per app folder).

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
Run `docker compose up -d && pnpm test && pnpm e2e` before deploying.

Planned follow-ups: built in "campus manager roles" above (fees/phone privacy dropped).

## 1. Architecture summary

pnpm TypeScript (`strict`) monorepo targeting Node `>=22.13` and PostgreSQL `>=16` (local/CI PostgreSQL `17`):

- **`apps/web`** — Next.js `16.4.6` App Router + React `19.3.1` + Tailwind v4 + Radix UI. Uses `src/proxy.ts` for zone guards (`/app` student portal, `/admin` campus admin, `/hq` Super Admin, `/mfa/*` enforcement, legacy `308` redirects, `/blogs*` `410`, and `RESERVED_PRACTICE_ROUTES` redirects to `/practice`). Standalone production build runs via `apps/web/scripts/start-production.ts` (pre-validates env before booting Next) in a multi-stage non-root (`node`, UID `1000`) image (`apps/web/Dockerfile`), exposing `/api/health` and DB-checked `/api/ready`.
- **`apps/worker`** — Standalone `pg-boss` worker bundled via `esbuild` in a multi-stage non-root (`node`, UID `1000`) image (`apps/worker/Dockerfile`). Executes background email notifications, Codeforces/GitHub sync jobs, readiness recomputation (with 60 s debounce) and quarterly snapshots, PDF export rendering (bytes purged after 5 min, metadata expired at 24 h), and daily maintenance purge jobs.
- **`packages/db`** — Drizzle ORM schema across tenancy, identity/auth, students, academics, assessments, work/verification, platforms/GitHub/metrics, readiness/snapshots, opportunities, events/clubs/landing, exports, notifications, and operations. `40` migrations (`0000`–`0039`), including `0039_session_token_digests` (irreversible SHA-256 session-token digest backfill; never downgrade to plaintext-session code). Separate `release-migrate.ts` entry point uses `DATABASE_URL_MIGRATOR`; runtime `campus_app` role has no DDL rights and cannot `UPDATE`/`DELETE`/`TRUNCATE` `audit_log`. Guarded `db:reset:local` refuses non-local or non-`_dev`/`_test` databases; `seed:prod-bootstrap` seeds only `14` settings and `9` assessment types with `0` users/students.
- **`packages/core`** — Domain logic and Data Access Layer (`dal/`), Better Auth integration (`auth/`), RBAC/ABAC authorization (`authz/`: `getViewer`, `can`, `scopeFor`, branded `Scope`, `action()`, `route-handler.ts`, `route-manifest.ts`, `audit-denied.ts`, field projectors), readiness scoring engine (`scoring/`), CSV/PDF export registry (`exports/`, 46 `ListDefinition`s + subject own-data export), dry-run/transactional CSV imports (`imports/`), structured pino logging with request-ID correlation and PII redaction (`log/`), and Sentry scrubbing (`observability/`).
- **`packages/integrations`** — Provider adapter contracts (`adapters/`, `data-state.ts`, `sync/`), public-API Codeforces client + canary, and GitHub OAuth/sync client. LeetCode/CodeChef/GFG/HackerRank default to manual-verified mode.
- **`packages/config`** — Shared ESLint, Prettier, `tsconfig.base.json`, and strict Zod env validation (`loadServerEnv` / `loadPublicEnv`, failing with missing variable names only).

## 2. Operations, architecture, and QA docs index

### Operations runbooks (`docs/ops/`)

- [`docs/ops/deploy.md`](docs/ops/deploy.md) — Staging release, separate migration step (`release-migrate.ts`), rolling rollout, migration `0039` constraints, and rollback procedure.
- [`docs/ops/restore.md`](docs/ops/restore.md) — Encrypted logical backups (`age`), PITR target configuration, and recovery steps (RTO `4 h` / RPO `15 min` pending owner confirmation).
- [`docs/ops/incident-response.md`](docs/ops/incident-response.md) — Triage, containment, severity escalation, and required OQ-14 operator contacts.
- [`docs/ops/platform-api-breakage.md`](docs/ops/platform-api-breakage.md) — Inspecting `/hq/jobs`, preserving last-known-good metrics/freshness on Codeforces/GitHub outages, and manual-mode handling.
- [`docs/ops/credential-rotation.md`](docs/ops/credential-rotation.md) — Inventory and rotation procedures for `BETTER_AUTH_SECRET`, DB, SMTP, GitHub, and Sentry credentials (noting no automatic MFA rekey tool).
- [`docs/ops/bulk-import-mistakes.md`](docs/ops/bulk-import-mistakes.md) — Containing bad roster/academic/assessment imports using import job IDs and audit trails.
- [`docs/ops/start-of-term.md`](docs/ops/start-of-term.md) — Term rollover checklist: pre-term recovery point, academic structure/year map, roster imports, and domain verification.

### Automation, local production, ADRs, and QA

- **CI/CD & scripts:** [`.github/workflows/ci.yml`](.github/workflows/ci.yml) (checks, tests, ops tests, image builds), [`.github/workflows/release.yml`](.github/workflows/release.yml) (disabled-by-default manual release orchestration), [`scripts/release/rollout.sh`](scripts/release/rollout.sh), [`scripts/backup/pg-dump.sh`](scripts/backup/pg-dump.sh) (encrypted `age` dump, 30 daily / 12 monthly retention), [`scripts/backup/restore-drill.mjs`](scripts/backup/restore-drill.mjs), [`compose.production.yml`](compose.production.yml), and [`docs/production-local.md`](docs/production-local.md).
- **Architecture Decision Records (`docs/adr/`):** [`0001`](docs/adr/0001-stack-and-monorepo.md) stack/monorepo, [`0002`](docs/adr/0002-postgresql-and-drizzle.md) PostgreSQL/Drizzle, [`0003`](docs/adr/0003-better-auth-and-db-sessions.md) Better Auth/DB sessions, [`0004`](docs/adr/0004-pg-boss-worker.md) pg-boss worker, [`0005`](docs/adr/0005-integration-policy.md) integration policy, [`0006`](docs/adr/0006-interview-practice-boundary.md) Interview Practice boundary, [`0007`](docs/adr/0007-postgresql-row-level-security.md) deferred PostgreSQL RLS, [`0008`](docs/adr/0008-audit-hash-chain.md) deferred optional audit hash-chain.
- **QA & final reports:** [`docs/qa/keyboard.md`](docs/qa/keyboard.md), [`docs/reports/phase-25-prompt-25.5.md`](docs/reports/phase-25-prompt-25.5.md), [`docs/reports/phase-25-final-audit.json`](docs/reports/phase-25-final-audit.json), [`docs/reports/phase-25-acceptance.json`](docs/reports/phase-25-acceptance.json), [`docs/reports/phase-25-restore-drill.json`](docs/reports/phase-25-restore-drill.json).

## 3. Deferred roadmap pointers (unimplemented in current build)

- **Interview Practice (`prompts.md` §12; `plan.md` §11.14–§11.15):** Milestones **IP-1 through IP-8** (CMS/content library, topic/question bank, mock-test engine, browser IDE, practice widgets, isolated Judge0 >= 1.13.1 runner, coding judge/contests, optional readiness integration). Current build keeps only the honest public placeholder `/practice` (`apps/web/src/app/(public)/practice/page.tsx`), `RESERVED_PRACTICE_ROUTES` redirects, the `content_editor` role shell boundary, and [`ADR-0006`](docs/adr/0006-interview-practice-boundary.md).
- **Automated Opportunity Ingestion (`prompts.md` §13; `plan.md` §11.6):** Milestones **OI-1 through OI-5** (Adzuna India API, ATS boards/RSS, deduplication/moderation queue, partner feeds). `opportunity_source` and `opportunity_candidate` tables are uncreated; manual opportunity CRUD and auto-archive are implemented and verified.
- **Conditional Adapters (`prompts.md` §13 & §14 OQ-06):** Automated LeetCode/CodeChef adapters remain deferred behind explicit owner/legal policy approval.
- **Retained Security/Architecture Debt:** Deferred PostgreSQL RLS ([`ADR-0007`](docs/adr/0007-postgresql-row-level-security.md)) and optional audit log hash-chain ([`ADR-0008`](docs/adr/0008-audit-hash-chain.md)).

## 4. Blocking owner inputs and launch prerequisites

Phase 25 cannot be marked `PASS` until the owner provides and verifies:

1. **OQ-15** — Hosting, managed PostgreSQL provider, region, budget, independent encrypted backup storage, and provider rollout adapter implementation/rehearsal (`P25-AC-2`, `P25-AC-5`, `G-16`).
2. **OQ-22** — Production SMTP/provider credentials in secret storage, verified sender, SPF/DKIM/DMARC DNS records, and institutional delivery test.
3. **OQ-01** — Approved production student/staff email domain allowlists and production application domain/TLS configuration.
4. **OQ-24** — Approved privacy, terms, help/about, consent, retention, and alumni-policy copy to replace the four draft banners (`P25-AC-4`).
5. **`SENTRY_DSN`** — Production `SENTRY_DSN` plus build-only `SENTRY_ORG` / `SENTRY_PROJECT` / `SENTRY_AUTH_TOKEN` in the deployment secret store; live symbolication, uptime monitors, and alert verification (`P25-AC-1`).
6. **OQ-14** — Named operations/on-call, backup/restore, and snapshot-schedule owners; confirmed RTO `4 h` / RPO `15 min` rehearsed at scale (`G-16`); signed desktop/390 px NVDA/VoiceOver human accessibility acceptance (`G-14`); external pen-test; and HQ/admin/student pilot UAT (`P25-AC-6`).
7. **OQ-16, OQ-02 & OQ-03** — Legacy MongoDB disposition; approved official campus names, activation policy, academic year map, production rosters, HQ TOTP bootstrap, reviewed staff grants, and HQ approval of scoring v1 and OSS policy.

## 5. Local verification commands

```sh
docker compose up -d
pnpm db:reset:local && pnpm db:migrate && pnpm db:seed:prod-bootstrap && pnpm db:seed:dev
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm test:authz
pnpm e2e
```
