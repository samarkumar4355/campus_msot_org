# Implementation Status: Campus MSOT

|                    |                                                                                        |
| ------------------ | -------------------------------------------------------------------------------------- |
| **Overall status** | **Phases 1–24 PASS; Phase 25 BLOCKED; Interview Practice preview routes in progress.** |
| **Last updated**   | 2026-12-07 (upstream `7443518` pulled; Interview Practice changes reconciled)          |
| **How to proceed** | Continue Interview Practice incrementally; resolve launch inputs before deployment.    |

## Post-merge change: Products (2026-12-07, PRs #4, #5 and `feat/products-polish`)

- **Products** (`/app/products`, `/admin/products`, `/hq/products`): students publish products
  (optionally from a project) with logo, screenshots and team. The president of the owner's campus
  edits, hides or deletes them; HQ only reads. Migration `0043_products`.
- **Votes, reviews and reports.** Students vote, review (1–5 stars) and report on other students'
  products, across campuses. The owner replies. Open reports show on `/admin/products` for the
  owner's campus president. Products add to readiness: live link 0.5; launched with 3+ reviews from
  others 0.5. Migration `0045_product_engagement`.
- **Polish.** Skeletons on every Products page, instant votes, image placeholders, 44px touch areas
  on small buttons, tabular counts, balanced titles. Deleting a product or your own review now
  shows Undo (`product.restore`, `product.review_restore`); reviews are soft-deleted and a new
  review from the same student revives the row without the old reply. Migration
  `0046_product_review_soft_delete`.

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

## Owner-authorized Interview Practice development (in progress)

The owner asked to begin Interview Practice despite the prior deferral. This authorizes incremental
local implementation only; it does not mark Phase 25 `PASS`, clear its owner inputs, or authorize a
content launch or deployment.

**Delivered in this slice:** the public `/practice` catalogue, six category outlines at
`/practice/[category]`, 18 topic-outline previews at `/practice/[category]/[topic]`, and index
previews at `/practice/questions` and `/practice/roadmaps`. All are labelled as previews. Added the
first content foundation: practice category/topic/content-version schemas, draft and rights-review
publication gates, field projection rules, and migration `0044_big_prism.sql`. Every database-backed
practice topic and content version remains private to anonymous projections, including published
rows, until a published-only reader exists; public previews use static catalogue data. No lessons,
questions, answer keys, roadmap steps, usage counts, student data, progress tracking, or code
execution are presented as live. Unsupported category or topic slugs return 404; `/ide`,
`/mock-tests`, `/contests`, and `/learn` remain reserved redirects. The route manifest and
authorization matrix include all implemented routes. The hub and question-bank track cards now use
six distinct local stock-photo covers in place of numbered tiles; their source and license are
recorded in [track-photo-sources.md](apps/web/src/components/practice/track-photo-sources.md). The
first question-bank cover loads eagerly with sizes matched to its two-column layout; remaining
covers load lazily.

**Verification after pulling and reconciling upstream `7443518`:**

- `pnpm format:check`, `pnpm lint`, and `pnpm typecheck`: **passed**.
- `pnpm exec vitest run --project unit --project dom`: **80 files, 971 passed**.
- `pnpm exec vitest run --project unit packages/core/src/authz/authz.test.ts`: **1 file, 20 passed**.
- `pnpm test:authz`: blocked before tests when test-database migration could not create the `drizzle`
  schema; the test database is unavailable.
- `pnpm db:generate`: **passed**; practice migration is `0044_big_prism.sql`, after upstream
  `0043_products`.
- `pnpm build`: blocked by sandbox port-binding denial during Turbopack parsing
  (`Operation not permitted`); no workaround attempted.
- `pnpm test`: Vitest global setup failed before collecting tests when test-database migration
  could not create the `drizzle` schema. The unit/DOM suite passed separately; no database
  integration tests ran, and this session did not connect to Supabase or another non-local
  database.
- Integrated-browser verification: all 27 Practice routes returned HTTP 200 with one page heading
  and no horizontal overflow at 390 px. The hub, a topic, question bank, and roadmap also had no
  overflow at 320, 390, 768, 1024, or 1440 px. All 12 track-card photos loaded and use decorative
  alt text. A fresh question-bank reload showed no image preload or LCP warnings after correcting
  the first cover's responsive `sizes`; an existing Next.js font-preload warning appeared in an
  earlier browser check. No browser page errors were observed. The full Playwright E2E suite remains
  unrun.

**Owner-approved implementation boundaries (2026-12-07):** original lesson/question content may be
authored only as unpublished drafts until the owner reviews rights and approves publication.
Anonymous mock-test result tokens last 7 days and anonymous attempt rows are purged after 30 days.
JavaScript, TypeScript, and Python execution is browser-only; no server runner or server judge is
approved. Diagrams may be original and based on `plan.md`, with accessible descriptions. Public
leaderboards and promotions are disabled; promotions require recorded content ownership and speaker
consent. Practice scores remain separate from campus readiness. CMS access remains unresolved:
existing `practice:manage` authorization permits Super Admin and `content_editor`; do not grant roles
or expose CMS workflows until the owner confirms the policy.

**Still gated/incomplete:** OQ-09 remains a public-publishing gate, not a blocker to private draft
authoring. CMS/API workflows, questions, roadmap steps, mock tests, browser IDE, quiz-only contests,
interactive diagrams, and local progress remain unimplemented. Migration `0043` is generated but
not applied; no seed data was added. Do not add a server runner, public leaderboard, promotional
content, or readiness linkage without a new owner decision.

## Phase list

| #   | Phase                                                      | Status   | Size |
| --- | ---------------------------------------------------------- | -------- | ---- |
| 1   | Repository baseline and monorepo foundation                | **PASS** | M    |
| 2   | Data architecture core                                     | **PASS** | M    |
| 3   | Frontend foundation (design system and shells)             | **PASS** | M    |
| 4   | Authentication core                                        | **PASS** | L    |
| 5   | Authorization core and route boundaries                    | **PASS** | L    |
| 6   | Student activation and session management                  | **PASS** | M    |
| 7   | HQ structure and admin management                          | **PASS** | M    |
| 8   | Student records management and CSV export framework        | **PASS** | M    |
| 9   | Student CSV import                                         | **PASS** | M    |
| 10  | Onboarding gate and profile editing                        | **PASS** | M    |
| 11  | Integration framework, worker and Codeforces               | **PASS** | M    |
| 12  | GitHub integration and Open Source Tracker                 | **PASS** | L    |
| 13  | Work items, verification queue and notifications           | **PASS** | L    |
| 14  | Manual platform stats and programming leaderboards         | **PASS** | M    |
| 15  | Academic records (SGPA only since 2026-12-07)              | PASS     | L    |
| 16  | Readiness engine, configuration and ranks                  | **PASS** | L    |
| 17  | Student dashboard and quarterly snapshots                  | **PASS** | M    |
| 18  | Opportunities (manual)                                     | **PASS** | M    |
| 19  | Events, clubs, public events page and landing cards        | **PASS** | S–M  |
| 20  | Student directory and profile view                         | **PASS** | M    |
| 21  | Campus Admin overview, follow-up, team and activity        | **PASS** | M    |
| 22  | HQ overview, cross-campus comparison and reports           | **PASS** | M    |
| 23  | PDF exports and export completion                          | **PASS** | M    |
| 24  | Security, privacy, performance and accessibility hardening | **PASS** | L    |
| 25  | Release readiness and final system acceptance              | BLOCKED  | M    |

**Deferred** (not part of the current build):

- the Interview Practice milestone (prompts.md §12);
- automated opportunity ingestion (prompts.md §13);
- the conditional automated LeetCode and CodeChef adapters.

## Phase entries

### Phase 25: Release readiness (BLOCKED on owner inputs)

25.1 READY was independently verified without code edits: Phase 24 checks, IDOR, crawler, performance and accessibility suites passed. Prompt 25.2 implements production images, strict startup validation, Sentry privacy and source maps, request logging, DB readiness and legacy redirects. CHECKS passed 140 files / 1,412 tests; AUTHZ passed 28/28. Both images build and run locally as UID 1000; 26 missing-setting startup probes and actual DB-failure/telemetry checks pass. Browser results: 183 passed, four host-sleep timeouts and two existing skips in the full run; all four interrupted cases passed with `pnpm e2e --last-failed`. All 187 non-skipped cases are verified; no uninterrupted full-run PASS is claimed. Crawler, 330 axe scans and 656 links passed. Zero dependency advisories; secret/log scans and 951 frozen source/config hashes passed. The local 25.2 gate was met before 25.3.

Prompt 25.3 adds CI image builds, disabled-by-default manual release orchestration, a separate migration entry point, encrypted logical backups with 30 daily/12 monthly retention, an executable local restore drill, and seven operations runbooks. Fresh CHECKS passed 140 files / 1,412 tests; six operations tests, ShellCheck and actionlint passed. The actual drill restored an encrypted 348,245-byte dump into a fresh isolated PostgreSQL container, ran production-mode migrations with migration credentials only, matched 80 table counts and four sample hashes, and checked restricted runtime privileges in **3.343 s**. The 300-student source inventory was unchanged; the owned destination and temporary identity were removed. [25.3 report](docs/reports/phase-25-prompt-25.3.md), [drill evidence](docs/reports/phase-25-restore-drill.json).

P25-AC-2 remains BLOCKED for the provider-specific rolling adapter and hosted validation. P25-AC-5's local drill is complete, but managed PITR, independent storage/scheduling and operational ownership remain BLOCKED on OQ-15/OQ-14; RTO 4 h and RPO 15 min await owner confirmation. Runbooks document existing limits: no general Codeforces/GitHub manual-stats switch and no automatic MFA rekey tool for auth-secret rotation. The 25.3 local completion gate was met before 25.4; provider-dependent criteria remain blocked.

P25-AC-4 is BLOCKED: OQ-24 final privacy, terms, help and about text, consent and retention/alumni approval are missing; draft banners remain. OQ-15, OQ-22, OQ-01, SENTRY_DSN, OQ-14 and OQ-16 also remain missing. Live Sentry verification, provider-specific release/backup procedures and final launch acceptance remain blocked as mapped in the [25.2 report](docs/reports/phase-25-prompt-25.2.md). Exact current requests: select hosting/managed PostgreSQL providers, region and budget (OQ-15); name operations/on-call, backup/restore and snapshot owners and confirm the recovery targets (OQ-14). No migration/seed change, commit, push, deployment or non-local DB operation. No deployment without explicit owner instruction in this chat.

Prompt 25.4 completed fresh local acceptance: **15 global criteria PASS, G-14 and G-16 BLOCKED on human accessibility and provider backup/ownership inputs**, plus only the two §§12/13 product deferrals. All 20 launch-checklist items have evidence or exact Owner actions. Final CHECKS after the performance-harness repair passed 140 files / 1,412 tests (246.96 s), with both builds; AUTHZ 28/28, export coverage/security 51/51. Full E2E passed uninterrupted: **187 passed / two existing gallery mobile skips**, zero failures/flaky cases (20.1 min). Three crawlers, 107 templates / 330 axe scans, 657 links and 52 screenshots passed. Fresh GitHub checks and desktop/mobile live Codeforces worker traces passed. K6: leaderboard p95 19.511334 ms at 50 rps, directory p95 42.02 ms, five 10,000-row CSVs max 218.010959 ms; zero errors/drops. G1 restore rerun passed in 3.146 s.

The initial seeded-test fixture collision (146 failures) and performance startup failure are preserved in the [25.4 report](docs/reports/phase-25-prompt-25.4.md) and [acceptance manifest](docs/reports/phase-25-acceptance.json). The test DB was reinitialized using guarded reset/migration and transactional fixtures. Only performance tooling changed: it now uses the production launcher, explicit DEMO settings and a temporary loopback telemetry collector; validation and application behavior are unchanged. No new skips, assertion weakening or schema changes. Final dev state: 300 DEMO students, zero users/sessions; owned temporary services stopped.

**Prompt 25.5 final audit — Phase 25 BLOCKED on owner inputs; local build and verification PASS.**

- **Prerequisites & diff review (A1–A3):** Re-read `prompts.md` §0, Phase 25 (`P25-AC-1…7`), §11, §14 and `plan.md` §21; verified all 974 prerequisite source hashes, branch `phase-15-progress` at HEAD `3bf9151c3bf4adc5bf3759652f371b02678f75d6` (empty index), and reviewed the complete dirty-worktree diff plus Prompts 25.2–25.4 deliverables.
- **Repairs & dependency security (A7–A8):** Targeted `pnpm` overrides in `pnpm-workspace.yaml` patched `cross-spawn` (`7.1.1`) and `minimatch` (`11.0.10`); final `pnpm audit` reports **0 advisories**. Fixed a worker/cleanup foreign-key race (`platform_sync_state` referencing `external_account`) in `e2e/events.spec.ts` and `e2e/clubs-and-landing.spec.ts` by calling `clearStudentPlatformData` in `finally`.
- **Re-executed verification (A4–A6):**
  - `CHECKS`: format, lint, strict typecheck, **140 files / 1,412 tests (296.13 s)**, and web/worker builds passed after dependency repair; `format:check && lint && typecheck` passed again after E2E cleanup fixes.
  - `DB-CHECKS`: guarded local reset, migrations through `0039`, `seed:prod-bootstrap`, and `seed:dev` passed; final dev DB holds 300 DEMO students, 0 users, 0 sessions.
  - `AUTHZ / IDOR`: **3 files / 28 tests passed (39.31 s)** — 110 actions, 10 handlers, 126 routes, 236 matrix rows (0 missing); 72 IDOR actions / 435 audited denials / 134 controls, 25 HTTP, 19 scoped reads, 99 read-payload cases; 99/99 audit completeness.
  - **Connected role journey (`e2e/final-system-journey.spec.ts`) & full E2E:** Uninterrupted full run passed **189 passed, 2 existing mobile gallery skips, 0 failed, 0 flaky (22.4 min)** (`desktop-chromium` 79, `mobile-390` 77 + 2 skips, `hardening` 16, `production` 17). The connected journey traced HQ setup → CSV import → activation email → onboarding → 4 work reviews → readiness → snapshot → targeted opportunity → reports → parsed CSV/PDF exports → own-data export and denied/reserved roles on desktop (96.7 s) and 390 px mobile (94.0 s).
  - **Containers, runtime & restore drill:** Rebuilt `web` and `worker` images run as `node` (UID 1000) with healthchecks; 26 missing-env probes exit 1 with variable names only; DB outage returns readiness `503`; scrubbed web/worker Sentry envelopes reach only a loopback collector; legacy 308/410 redirects and private source maps pass. Encrypted restore drill passed in **3.554 s** (80 tables, 4 sample hashes, 300 DEMO students, restricted runtime privileges).
- **Scans & deferred scope (A7, A9–A10):** 1,069 repo files scanned (0 configured-secret findings, 0 broken relative Markdown links, 0 unfinished TODO/FIXME markers, only `.env.example` tracked). Gitleaks scanned 15 commits and the worktree (0 real secrets). `prompts.md` §12 (Interview Practice; honest `/practice` placeholder + `RESERVED_PRACTICE_ROUTES` + `ADR-0006`) and §13 (automated opportunity ingestion; no `opportunity_source` / `opportunity_candidate` tables) remain unimplemented. Evidence: [25.5 report](docs/reports/phase-25-prompt-25.5.md), [final audit manifest](docs/reports/phase-25-final-audit.json).

### Overall Project Summary and Owner Launch Actions

Phases 1–24 are **PASS** and all current-scope local build, security, privacy, functional, container, and restore-drill verification for Phase 25 is complete and passing (`P25-AC-3` and `P25-AC-7` PASS locally; `15/17` §11 global criteria PASS, `G-14` and `G-16` BLOCKED on owner/human inputs; `§12` and `§13` remain DEFERRED). **Phase 25 remains BLOCKED (not PASS) and nothing has been committed, pushed, or deployed.**

**Owner inputs and launch actions still required before staging/production launch:**

1. **OQ-15 (Hosting & infrastructure):** Select hosting and managed PostgreSQL providers, region, budget, and independent encrypted backup storage; authorize staging infrastructure, implement/rehearse the provider rollout adapter (`P25-AC-2`), and configure managed PITR + nightly backup schedule/alerts (`P25-AC-5`, `G-16`).
2. **OQ-22 (Production email & DNS):** Supply production SMTP/provider credentials in the deployment secret store and verified sender; configure and verify SPF, DKIM, and DMARC records and institutional inbox delivery.
3. **OQ-01 (Domains & TLS):** Approve production student and staff email-domain allowlists and configure production application domains/TLS.
4. **OQ-24 (Legal & retention copy):** Provide approved privacy notice, terms of service, help/about text, consent language, and retention/alumni policy to replace the four draft pages and remove `DraftReviewBanner` (`P25-AC-4`).
5. **`SENTRY_DSN` (Observability):** Provision production `SENTRY_DSN` and build-only `SENTRY_ORG` / `SENTRY_PROJECT` / `SENTRY_AUTH_TOKEN` in the secret store; verify hosted ingestion, remote symbolication, uptime monitors, and alert routing (`P25-AC-1`).
6. **OQ-14 (Operational ownership & human acceptance):** Name operations/on-call, backup/restore, and snapshot-schedule owners; confirm RTO 4 h / RPO 15 min and rehearse restore at representative scale (`G-16`); appoint an accessibility reviewer for signed desktop/390 px NVDA/VoiceOver acceptance (`G-14`); and complete HQ/admin/student pilot UAT plus an independent external tenancy/IDOR/auth pen-test on staging (`P25-AC-6`).
7. **OQ-16, OQ-02 & OQ-03 (Data & bootstrap governance):** Confirm legacy MongoDB disposition (OQ-16); approve official campus names, activation policy, academic year map, production rosters, HQ TOTP bootstrap, reviewed staff grants, and HQ sign-off on scoring config v1 and OSS policy.

### Phase 24: Security, privacy, performance and accessibility hardening (PASS, 2026-12-04)

**Prompts 24.1–24.5 complete. Mandatory final audit PASS; P24-AC-1 through 6 all met. Phase 25 Kickoff READY in a new chat.** Fresh source and runtime evidence, repair/failure history, recovery and role traces: [24.5 final report](docs/reports/phase-24-prompt-24.5.md), [hardening backlog](docs/reports/phase-24-hardening-backlog.md), [final audit manifest](docs/reports/phase-24-final-audit.json). Prior deliverables: [24.2](docs/reports/phase-24-prompt-24.2.md), [24.3](docs/reports/phase-24-prompt-24.3.md), [24.4](docs/reports/phase-24-prompt-24.4.md).

| Criterion                | Final evidence                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P24-AC-1 Security        | 110/110 actions, 10/10 handlers, 125/125 routes, 235 matrix rows: 100%. IDOR: 72 UUID actions / 435 audited denials, 19 scoped page bindings, 25 HTTP cases; all 35 dynamic routes classified. Three browser projects pass 27-path public/sitemap crawl, 300-student canaries and 88 private-page redirects. CSP/nonces, headers, rate limits, Origin and XSS pass. Dependency audit has no findings/exceptions. |
| P24-AC-2 Privacy         | Ten read endpoints × nine actors = 90 allowlist cases. Four captured logs include actual server/worker stdout and pass privacy scans; 31 synthetic credential literals absent. Seven configured secret values absent from 85 client assets. ADR-0007 defers RLS with pooling/SET LOCAL, table/service-policy and test-adoption criteria in prompts §15.3.                                                        |
| P24-AC-3 Retention/audit | Daily maintenance.purge, every token/session/import/export/contact purge class and typed two-year default tested; audit history retained. AC-OPS-02 is 99/99 (95 actions/four handlers). Runtime UPDATE/DELETE/TRUNCATE denied with unchanged audit rows. ADR-0008 defers the optional chain pending independent anchoring/operations design.                                                                    |
| P24-AC-4 Performance     | Final k6 leaderboard p95 20.9735 ms at 50 rps/1000 students; directory p95 41.0714 ms; five full 10000-row CSVs max 222.7777 ms. Zero failures/drops. EXPLAIN/index experiment retained; unused candidate rolled back. Live 200 ms logging verified; matching staging config awaits Phase 25 application.                                                                                                        |
| P24-AC-5 UX              | Manifest 107/107 modules, 330 light/dark role/state axe scans, zero serious/critical. Seven keyboard journeys and checklist, 656 internal-link checks, 52 screenshots / 13 screens / four widths, all four contact sheets visually reviewed. Human NVDA/VoiceOver remains prelaunch work.                                                                                                                        |
| P24-AC-6 Gates           | Guarded fresh dev/test migration through 0039 and DEMO/bootstrap; format/lint/strict types, 135 files / 1364 tests in 226.69 s and both builds; AUTHZ 28/28 in 36.60 s; full E2E 180 passed / two established gallery skips in 18.6 min, no failures/retries; final coordinator exit 0.                                                                                                                          |

**Final repairs.** Session tokens now persist only as SHA-256 digests through a version-pinned adapter; migration 0039 backfills existing sessions while preserving their signed cookies. Correctly signed stored digests/references cannot authenticate. Refresh, logout, revocation and legacy continuity are tested. MFA enrollment previously left another pre-enrollment session authenticated; the user-update hook now revokes earlier sessions before publishing the enabled flag, audits actor/roles/count, and preserves the verified replacement cookie. Real two-session/TOTP regression and desktop/mobile browser journeys pass. Development token-bearing URLs/browser diagnostics no longer forward to server logs, and Playwright captures all owned server/worker stdout. Rendered internal links/fragments are checked. No new product feature or deferred §§12/13 implementation was added.

**Decisions and retained debt.** [ADR-0007](docs/adr/0007-postgresql-row-level-security.md) defers RLS; [ADR-0008](docs/adr/0008-audit-hash-chain.md) defers the optional chain. **OQ-24 remains pending legal approval**, with the explicit configurable two-year deactivated-contact default and draft legal banners; it blocks Phase 25 PASS/launch, not this Phase 24 gate. OQ-23 remains off. Nine historical credential-matrix approximations remain explicit alongside real dedicated protocol tests; no new action uses them. CSV full-result materialization before the 50000-row cap, at-least-once SMTP, pg deprecation and external-provider dependence remain documented limits. No performance deviation was needed.

**Failure history and recovery.** One earlier full E2E run had 179 pass/two skips/one HQ responsive timeout with a 16-minute heartbeat gap consistent with host suspension; the unchanged case passed in 23.6 s. A later run was deliberately interrupted to repair the reproduced MFA gap. These were superseded by the complete final passing run. The report preserves focused-test/harness failures too. Stop old app/worker instances for the one-way 0039 backfill, deploy hash-aware code, retain digests on recovery; plaintext-aware downgrade requires session revocation and reauthentication.

All 918 frozen source/config hashes match; HEAD/index unchanged, no unexpected/missing inherited files, no new secrets, and only .env.example tracked. The final DB has 300 students, zero QA fixture users/students, no plaintext sessions or experimental index. Owned web/worker listeners stopped. No commit, push, deployment, GitHub CI run or non-local DB operation. Phase 25 still needs production hosting/domains/email/DNS, legal/retention approval, SENTRY_DSN, operations/backup/restore ownership, legacy-data disposition and human screen-reader acceptance; see PHASE_HANDOFF.md.

### Phase 23: PDF exports and export completion (PASS, 2026-12-04)

Prompt 23.1 independently reverified Phase 22: guarded DB-CHECKS through 0037 and bootstrap, CHECKS (127 files / 1,273 tests), AUTHZ 21/21, E2E 150 passed / two established mobile gallery skips. The 37 inherited paths, 34 source hashes and 22 runtime ListDefinitions matched the handoff; kickoff changed no repository files.

Prompt 23.2 implements additive migration 0038 (`export_job`), projected request snapshots, transactional ID-only pg-boss enqueue, worker-only PDF rendering, requester/current-grant checks for polling and download, strict 24-hour expiry, five-minute byte/snapshot purge, queued completion notifications, and a selectable PDF action on the student list. Every PDF request is audited. Cross-list menus/coverage, sensitive-export fresh authentication and student own-data exports remain Prompt 23.3.

Focused validation: five parsed-PDF/integration tests pass, AUTHZ 21/21 passes, and both desktop/mobile PDF browser journeys pass (2/2). Portrait/landscape first and last pages were visually inspected. Final guarded DB-CHECKS through 0038 and bootstrap pass. CHECKS passes formatting, lint, strict typecheck, **128 files / 1,278 tests in 200.43 seconds**, and web/worker builds. AUTHZ passes **21/21 in 26.35 seconds**. Full E2E passes **152 tests / two established mobile gallery skips in 11.6 minutes**, with no failures/flaky tests. Initial authorization/database table-inventory failures were corrected without weakening assertions; the focused regression passes 69/69. All 67 frozen source/config/migration hashes match, with 40 Phase 23 paths / 71 total intended paths, nothing staged and HEAD unchanged. **Prompt 23.2 is COMPLETE; Prompt 23.3 is READY.** Phase 23 remains IN PROGRESS until 23.4. Existing esbuild/cross-spawn dependency advisories are recorded for Phase 24; no PDF dependency advisory was reported. No commit, push, deployment or non-local DB operation. Details and dependency/recovery notes: [Prompt 23.2 report](docs/reports/phase-23-prompt-23.2.md).

Prompt 23.3 adds shared CSV/PDF menus across all 38 admin/HQ list routes and expands the registry to 46 definitions. Coverage explicitly classifies all 64 routes and traces actual rendered menus. Selected sensitive columns require fresh authentication; CSV/PDF audits retain actual sensitivity. Student settings supplies subject-scoped JSON/CSV for profile, links, work, metrics, readiness and academics, excluding private review notes and secrets. Three combined downloads per calendar IST day use the atomic Postgres rate-limit store. No new dependency, migration or seed change.

**Prompt 23.3 COMPLETE; Prompt 23.4 READY when invoked.** Precheck matched all 67 source hashes / 71 inherited paths and reran five PDF tests. Final guarded DB-CHECKS passed migrations through 0038, DEMO seed and settings/scoring bootstrap. CHECKS passed format, lint, strict typecheck, **130 files / 1,322 tests in 208.38 seconds**, and web/worker builds. AUTHZ passed **21/21 in 27.08 seconds**. Full E2E passed **156 tests / two established mobile gallery skips in 12.4 minutes**, with no failures or flaky retries. All 40 coverage cases pass across 38 list routes / 46 registered definitions; own-data isolation, private-note exclusion, selected-column re-auth and combined IST-day quota pass.

New export controls exposed ambiguous legacy DOM/browser locators. Presentation tests received router/options context; browser assertions now select semantic form controls and exact expected feedback. Assessment/landing repairs pass 4/4, session-management checks pass 6/6; failure/interruption history is retained. The last change after the full CHECKS run was one E2E notice-selector line; format/lint/typecheck were rerun afterward, and the complete browser suite then passed. Application code and all unit/integration tests remained unchanged. No assertions, timeouts, retries, scoring formulas or privacy defaults were weakened.

Post-run SQL confirms actual export sensitivity and own-data success/quota audit outcomes. All **109 source/config/migration hashes** match; all **114 intended paths / 59 prompt-owned paths** are accounted for, nothing staged and HEAD unchanged. Whitespace, formatting, AST any/debug/unfinished-marker and configured-secret scans pass. No new dependency or migration, commit, push, deployment or non-local database action. No 23.3 blocker or owner input remains. Phase 23 stays IN PROGRESS until 23.4; existing dependency advisories remain for Phase 24. Full evidence, changed files and recovery: [Prompt 23.3 report](docs/reports/phase-23-prompt-23.3.md).

**Prompt 23.4 final audit PASS — P23-AC-1…4 and A1–A13 met.** Re-read requirements and reviewed the full intended diff. Fixed PDF header label resolution (including the roster's `batch` key and assessment type names), foreign-campus batch/section header disclosure, private student-name narrowing in metadata, and revoked+stale requester handling (404 before re-auth). New regressions reproduced the issues before repair. The browser trace now downloads the same 237 filtered rows as CSV and PDF and explicitly checks foreign-campus denials. Parsed text size is 9 pt; current first/last student and academic pages plus the unchanged-renderer landscape fixture are readable, with no text-boundary overflow or missing context.

Fresh guarded **DB-CHECKS** passed dev/test resets, migrations through 0038, DEMO seed and settings/scoring bootstrap. Final **CHECKS** passed format/lint/strict typecheck, **130 files / 1,324 tests in 212.93 seconds**, and web/worker builds. **AUTHZ 21/21** passed in 26.88 seconds. Full desktop/mobile/production **E2E 156 passed / two established mobile gallery skips in 12.3 minutes**, zero failed or flaky tests. A dedicated worker ran during CHECKS/AUTHZ and stopped cleanly; Playwright ran the real worker for all browser cases. Focused repair checks passed 51/51 and browser traces 6/6. Interrupted earlier validation is retained in the report and is not counted as a pass.

Post-run SQL confirms 237-row CSV/PDF audit parity and own-data success/quota outcomes. All **109 source/config/migration hashes** match; all **115 intended paths / eight audit-owned paths** are accounted for. All 102 intended TS/TSX files pass any/debug/unfinished-marker scans. No configured secrets, application export file writes, whitespace issues, staged changes or HEAD change (`3bf9151`). No new dependency/migration/seed, scoring/privacy-default change, unrelated feature, commit, push, deployment or non-local DB operation. Existing recorded dependency advisories remain for Phase 24. No Phase 23 blocker or owner input remains. **Phase 24 Prompt 24.1 is READY in a fresh chat, subject to its independent prerequisite gate.** Evidence, actual failures/repairs and recovery: [Phase 23 final report](docs/reports/phase-23-prompt-23.4.md).

### Phase 22: HQ overview, cross-campus comparison and reports (PASS, 2026-12-03)

Prompt 22.1 independently reverified Phase 21: guarded DB-CHECKS plus settings/scoring bootstrap, CHECKS (**124 files / 1,258 tests**), **AUTHZ 19/19**, and **E2E 150 passed / two established gallery skips**. The 72 inherited Phase 21 paths and 65 source/migration hashes matched the handoff. HEAD subsequently advanced externally to `3bf9151` (`phase 21`), leaving a clean Phase 22 baseline; this assistant did not commit or push.

Prompts 22.2–22.3 implement the HQ aggregate comparison, all required filters and charts, immutable snapshot trends, audited academic drill-downs and nine scoped reports with registered `reports.*` CSV exports. Direct comparison access is HQ-only; reports use campus grants and preserve title/field privacy. Focused validation passed **19 tests across four files**, **AUTHZ 21/21**, and **10 desktop/mobile browser journeys**, including all report routes, report 9's real CSV download, campus-admin report 2, academic audit persistence and denied scopes. Visual inspection corrected report table widths and chart labels. No dependency, schema, seed, configuration, PDF or deferred-module change.

**Prompt 22.4 final audit PASS — P22-AC-1…3 met.** Re-read the requirements and reviewed the full intended diff. Repaired overlapping-session snapshot double counts, selector hydration and URL/form synchronization; aligned analytics with the existing non-archived-campus selector contract. Regression fixtures preserve student-transfer work ownership and academic privacy. The browser fixture cleanup now transactionally locks linked accounts and removes their sync/cursor children before deleting them. No formulas, privacy defaults, assertions, retries or timeouts were weakened.

Fresh guarded **DB-CHECKS** passed dev/test resets and migrations through 0037, DEMO seed and settings/scoring bootstrap. **CHECKS** passed format, lint, strict typecheck, **127 files / 1,273 tests in 202.29 seconds**, and web/worker builds. **AUTHZ 21/21** passed in 29.38 seconds. Full desktop/mobile/production **E2E 150 passed / two established mobile gallery skips in 11.4 minutes**, zero failed or flaky tests. The accessible-row regression also passed **6/6 in 3.3 minutes** across three repeats per viewport. Historical host-sleep failures were retained and all gates rerun successfully.

HQ comparison → scoped academic drill-down and persisted audit → campus overview → report 9 → actual CSV download passed on both viewports. Campus-admin report 2, foreign-campus page/CSV denials, HQ denials and student report denials pass. Golden fixtures cover every comparison column, all nine reports, filter/export parity, empty campuses and aggregate payload privacy. Screenshots, axe and overflow checks pass. SQL confirmed two academic drill-down audits and two report 9 export audits. All **37 intended paths / 34 source hashes** pass scope, whitespace, marker/debug and secret checks. Nothing staged; HEAD remains `3bf9151`; no commits, push, deployment or non-local operations. No schema, dependency, configuration or PDF changes.

The handoff inventories all **22 registered CSV ListDefinitions**, with later export gaps explicit. No open Phase 22 defect or owner input. **Phase 23 Prompt 23.1 is READY in a fresh chat, subject to its own prerequisite verification.** Detailed evidence, actual failures/repairs, truthful history semantics and recovery: [Phase 22 report](docs/reports/phase-22-prompt-22.4.md).

### Phase 21: Campus Admin overview, follow-up, team and activity (PASS, 2026-12-03)

Prompt 21.1 independently reverified Phase 20: guarded local reset/migration/DEMO seed/settings bootstrap, formatting, lint, strict typecheck, **118 files / 1,229 tests**, both builds, **AUTHZ 17/17**, and **E2E 146 passed / two established skips in 11.8 minutes**. Initial branch/head and 56 uncommitted Phase 20 paths matched the handoff. HEAD advanced externally to `6816eb6` (`phase 20`), leaving a clean implementation baseline; this agent did not commit or push.

Prompt 21.2 implements nine campus-scoped SQL overview queries, replacing `/admin` with live StatTiles, Recharts and text equivalents. HQ selects a campus and opens the shared read-only view at `/hq/campus-overview`; its branded scope remains `all`. Roster, contributor, deadline and event filters make drill-downs and existing CSV exports honor the selected set. The shared follow-up predicate includes profile/handle, activity, assessment and sync checks; academic flags honor title and privacy. **The owner approved attendance below 75% in this chat.** No scoring formula changed. PR disqualification has no pending lifecycle, so that tile explicitly reports Not available and links to open-source review.

Eight integration tests cover golden aggregates, one query per panel, campus isolation, top-five limits, empty/unknown states, title/privacy enforcement, filter parity, bounded summaries and actual authz actors. Fixtures explicitly validate deferred opportunity constraints. Two presentation tests cover panels, URLs, text equivalents, read-only controls and axe. The generated AUTHZ suite includes a real overview-read case. Full browser runs exposed an existing assessment save/refresh race and an invalid opportunity fixture; assessment controls now disable during pending mutations, with a red/green regression test, and E2E opportunity targets are transactional. Browser denial assertions honor documented streaming not-found responses while requiring noindex and no private data. Native keyboard submission and an explicit draft-reload wait stabilize existing mutation journeys without changing server authorization or scoring formulas.

**Prompt 21.2 complete; aggregate correctness and scope gate passed.** Guarded DB-CHECKS reset, migrated through 0036 and DEMO-seeded the disposable local database, with settings/scoring bootstrap. Final CHECKS passed format, lint, strict typecheck, **121 files / 1,241 tests** and web/worker builds; AUTHZ **18/18**; full desktop/mobile/production E2E **148 passed / two established gallery skips in 10.8 minutes**, with no failing or flaky tests. The repaired mobile OSS/scoring journeys also passed **9/9** across three repetitions. Desktop/mobile overview screenshots were inspected; accessibility and no-overflow assertions pass. Source hashes match the verified code; all **41 intended changed/untracked paths** pass whitespace, debug and secret scans. Nothing is staged and HEAD remains `6816eb6`. **Prompt 21.3 is READY.** Failed-run history, actual commands and final evidence: [Prompt 21.2 report](docs/reports/phase-21-prompt-21.2.md).

Prompt 21.2 added no schema, seed, dependency, non-local database, commit, push or deployment change. Phases 22–25 and deferred implementations remain untouched. Phase 21 cannot PASS until its remaining prompts and final audit pass.

**Prompt 21.3 complete; academic tiering and audit redaction gate passed.** The 21.2 precheck passed eight DAL tests, two presentation tests, AUTHZ 18/18 and both browser viewports before edits. Shared SQL reason branches supply the overview preview, roster membership, full `/admin/followup` list and registered `followup` CSV. President/VP academic reasons are excluded; staff reasons honor HQ/student privacy and attendance strictly below 75%. `/admin/team` is read-only; additive migration 0037 preserves recorded login/activity timestamps across logout. Authenticated viewer activity is recorded only after existing session/MFA checks and prevents false inactivity flags after session deletion. `/admin/activity` projects non-sensitive fields and hides academic diffs for every campus-admin title before HTML/CSV serialization. `/hq/audit` provides all-campus records, academic diffs, actor/action/entity/IST-date/campus filters and registered `audit` CSV, including archived campuses.

Final guarded DB-CHECKS migrated through 0037, DEMO-seeded and bootstrapped settings/scoring. CHECKS passed formatting, lint, strict typecheck, **124 files / 1,257 tests** and web/worker builds; AUTHZ **19/19**; full desktop/mobile/production E2E **150 passed / two established gallery skips in 11.0 minutes**, with no failing or flaky tests. Focused cases passed **25/25**, operational/overview browser journeys **4/4**, and repaired shell navigation tests **10/10**. Screenshots were inspected. The logout/inactivity regression failed before repair and passed afterward. A SQL alias collision, worker serializer import, test selector/fixture issues and stale navigation expectations were repaired and required gates rerun; none were waived.

This prompt changes **41 paths**, with **71 total Phase 21 paths** unstaged; **64 TS/TSX source hashes** match the verified code. Scope, whitespace, debug and secret scans pass. HEAD remains `6816eb6`; no commit, push, deployment, dependency addition or non-local database operation. Retain the nullable timestamp columns and all audit/domain data on application rollback. **Historical 21.3 gate:** Prompt 21.4 was READY; Phase 21 awaited the final audit recorded below. No owner input is outstanding for 21.3; existing OQ-04/OQ-12 defaults remain unchanged. Full evidence and recovery notes: [Prompt 21.3 report](docs/reports/phase-21-prompt-21.3.md).

**Prompt 21.4 final audit PASS — P21-AC-1…5 met.** Re-read the requirements and inspected the full 71-path inherited diff, migration and snapshot; reverified 21.3 with 25 focused tests and AUTHZ 19/19. Repaired the activity tile/feed/CSV date-window mismatch and missing denial audit on the overview's foreign-campus filter. Explicit date filters replace the validated rolling-window shortcut. Extended the desktop/mobile browser trace from overview → pending verification → persisted decision/reduced backlog → follow-up export → team/activity, with scope, President and HQ denials. The intentional 60-second readiness recompute delay is unchanged; the test asserts its queued job and cleans up synthetic work/jobs.

Fresh guarded **DB-CHECKS** passed migration 0037, DEMO seed and settings/scoring bootstrap. **CHECKS** passed formatting, lint, strict typecheck, **124 files / 1,258 tests** (187.97 seconds) and both builds. **AUTHZ 19/19** passed (24.41 seconds). Full desktop/mobile/production **E2E 150 passed / two established mobile gallery skips in 10.7 minutes**, zero failures/flaky tests. Focused tests **26/26**, browser journeys **4/4**, audit-window presentation **3/3**. Tiering/redaction and every overview tile destination pass. Screenshots were inspected; accessible text equivalents, axe and no-overflow assertions pass.

The audit changes **12 paths**; **72 total Phase 21 paths** remain unstaged/uncommitted, with 60 inherited paths unchanged. All **64 TS/TSX files plus migration SQL** match the frozen tested source. Final scope, whitespace, debug and secret scans pass. HEAD remains `6816eb6`; no commits, dependencies, configuration changes, comparison/PDF/deferred work, deployment or non-local database operation. Retain migration 0037's nullable timestamp columns and all audit/domain history on application rollback; use reviewed forward migrations. No Phase 21 blocker/input remains; OQ-04/OQ-12 defaults and the explicit absent pending PR-disqualification queue remain unchanged. Full evidence: [Prompt 21.4 report](docs/reports/phase-21-prompt-21.4.md). **Phase 22 Prompt 22.1 is READY in a fresh chat**, beginning with its required Phase 21 re-verification. Phase 22 has not started.

### Phase 20: Student directory and profile view (PASS, 2026-12-03)

**Prompt 20.5 final audit: P20-AC-1…5 met.** Prompts 20.2–20.4 were independently verified against plan.md §4.5 and §11.3. HQ field privacy uses the full registry, hard maximum, fresh-auth server validation and `settings.update` audits. Migration 0036 backfills unique name-derived profile slugs, creates search indexes and assigns slugs to new profiles; student regeneration is audited and limited to once. The active-student directory supports scoped cross-campus browsing, trigram name/skill search, all specified filters, 24-card pagination, loading/empty/error states and the mobile FilterDrawer. Full profile and intercepted modal share the same authorized members projector, including for one's own profile route; only verified work and permitted resume links appear. Programming/OSS member rows now open the profile instead of the temporary drawer.

The audit repaired directory metadata/filter leaks, per-student hidden-field search matches, raw identifier fallbacks, and unprojected leaderboard fields. Hidden programming metrics are excluded before rank/filter calculation. Table containment, viewport-unit dialog positioning, a non-scrolling modal header and scroll-preserving navigation/focus repair the 390 px close-control failure. The modal dismissal slot is registered in the route manifest/matrix. Browser fixtures now establish/restore privacy settings and remove their readiness scores before deleting synthetic students. Serialized payload tests exclude private student data and pending work.

CHECKS passed formatting, lint, strict typecheck, **118 files / 1,229 tests** and web/worker builds. Final AUTHZ passed **17/17**. Full desktop/mobile/production E2E passed **146 with two established gallery skips in 11.7 minutes**, with no failing or flaky tests. All new Phase 20 cases passed on both viewports. Concurrent external testing required a temporary source-matched checkout with independent local Postgres/Mailpit services; all 53 changed source files matched by SHA-256, and the temporary services/checkout were removed after validation. The primary development database was guarded-reset, migrated, DEMO-seeded and bootstrapped for a clean handoff. No commit, push, deployment, new dependency or non-local database operation was performed.

**OQ-04 and OQ-12 remain open for HQ sign-off.** Keep the specified `directory.crossCampus = true` default. Disabling it restricts directory/profile access to the viewer's campus; leaderboard scope remains cohort by default. The requested student self-only skill narrowing uses the registry's Super Admin ceiling while retaining owner self visibility and HQ's global authority. Streaming not-found pages can retain HTTP 200; tests require not-found UI, noindex and no peer data, while the DAL throws `NotFoundError`.

Recovery: retain additive slug columns, constraints, trigger, helper functions, indexes and audits on application rollback; use reviewed forward migrations. No later-phase or deferred features were added. Full acceptance and repair evidence: [Prompt 20.5 report](docs/reports/phase-20-prompt-20.5.md). Final scope, TODO/debug, secret and whitespace scans passed across the 56 intended changed/untracked files; HEAD remains `520f11d` and nothing is staged. Phase 21 is READY for its fresh-chat Prompt 21.1 prerequisite verification.

### Phase 19: Events, clubs, public events page and landing cards (PASS, 2026-12-03)

**Final audit, Prompt 19.4: P19-AC-1…6 met.** Prompts 19.2–19.3 deliverables were independently verified against plan.md §9.7, §11.12, §11.16 and CR-16. Migrations 0034–0035 add events with false-by-default speaker consent, campus clubs and memberships, and HQ landing cards. Campus admins have grant-scoped CRUD; HQ manages global or campus events and campus clubs. Member events show own campus plus global events, upcoming first. Public event queries and metadata expose only public records through an allowlist projector, with speaker names only after consent. Public event routes are indexable and included in the public sitemap. Scoped event CSV exports and mutation audits are registered. Club details expose lead/member names only to authenticated same-campus members; join/leave and DEMO clubs work. HQ landing-card CRUD supports order, activation, safe internal/HTTPS links and HTTPS image URLs; only active cards render publicly.

The audit reproduced and repaired an HQ club move that retained memberships from the previous campus. Populated clubs now reject campus moves without deleting membership data; membership actions lock the club row to serialize changes with moves. Empty clubs can still move. New regression coverage also explicitly denies student event edits/deletes and confirms unchanged event data. Desktop and 390 px browser traces create a consented HQ public webinar, verify anonymous listing/detail and sitemap inclusion, reject a members-only event publicly, verify campus-isolated member events and CSV scope, join/leave a club, reject anonymous/other-campus club access, and edit an existing HQ landing card before checking its saved public description. Public HTML checks exclude fixture student names, emails and roll numbers and a nonconsenting speaker name.

**Validation:** guarded DB-CHECKS reset, migrated and DEMO-seeded the disposable local development database, including 12 clubs. The initial suite caught the new club-move regression; its focused repair run passed 2 files / 15 tests and the complete rerun passed **115 files / 1,218 tests**. CHECKS passed formatting, lint, strict typecheck, those **1,218 tests**, and web/worker builds. AUTHZ passed **15/15**. Full E2E passed **142 with two established gallery skips** in **10.3 minutes**, across desktop, 390 px mobile and production, with no failing or flaky tests. Direct production probes returned public events/sitemap 200, missing event 404 and anonymous private-route 307 redirects. The local settings bootstrap added defaults and an active scoring configuration for E2E; it created no users or students.

Scoped TODO/FIXME, deferred carousel/feed/widget, changed-path and secret scans were clear; prompts.md §12 implementations and reserved practice behavior are untouched. Snapshot comparison confirms no existing table changes beyond the new event-to-club FK. **OQ-28 remains open for HQ's formal speaker-consent policy; the safe default is false and names require explicit consent.** Recovery: retain the additive event/club/membership/landing-card tables and audits on application rollback and use reviewed forward migrations. No dependency, commit, push, deployment or non-local database operation was added. The pre-existing Phase 18 trace-test changes were preserved. Full evidence: [Prompt 19.4 report](docs/reports/phase-19-prompt-19.4.md). Phase 20 is READY for its fresh-chat Prompt 20.1 prerequisite verification.

### Phase 18: Opportunities (manual) (PASS, 2026-12-02)

**Final audit, Prompt 18.5: P18-AC-1…5 met.** The three-table manual schema and server validation, campus-fixed and HQ-targeted CRUD, five-tab student portal with all filters and bookmarks, and hourly lifecycle with scoped CSV exports were verified against plan §11.6. A new integration trace posts a campus internship, filters and opens it as a same-campus student, bookmarks it, verifies another-campus denial, advances past its deadline to `closed` and then to audited auto-archive, and publishes an HQ listing to all campuses. The browser test opens Apply in a new tab against a synthetic HTTPS response and verifies student CSV export returns 403. Existing tests cover campus-admin cross-campus action denial, body target tampering, anonymous redirect, student other-campus 404, IST lifecycle boundaries, scoped export counts, and roster-only profile matching.

Guarded DB-CHECKS passed local reset, migration, DEMO seed and **108 files / 1,186 tests**. CHECKS passed format, lint, typecheck, **108 files / 1,186 tests**, and web/worker builds. Full E2E passed **138 with two established skips** in **9.6 minutes** across desktop, 390 px mobile and production. AUTHZ passed **15/15**. The lifecycle job handler ran on fresh DEMO data and returned `{changed:0, archived:0, flaggedForReview:0}` because the seed contains no opportunities; fixture tests prove nonzero transitions. The required `adzuna|devpost|greenhouse|lever|rss` source scan returned no matches in `apps` or `packages`; scoped TODO/FIXME and common secret-marker scans were clear. Age is used only as a typed search filter and is not saved to a student profile or sent to analytics. §13 ingestion tables, adapters, import jobs, review queue and deduplication remain deferred. **OQ-07 stays open** for owner-approved sources; production program, degree and branch eligibility lists remain owner input, with DEMO data used locally. No new dependency, deployment or non-local database operation occurred in this audit. The worktree HEAD advanced to `69cdcb7` (`phase 18`) during the audit without a commit by this assistant; audit additions and final documentation remain uncommitted.

**Prompt 18.4 implementation:** Migration 0033 adds persisted lifecycle status (`upcoming`, `open`, `closing_soon`, `closed`) and a no-deadline review flag. The hourly `opportunity.lifecycle` singleton computes state at the exact opening, closing-soon and deadline boundaries, archives published listings 14 days after the deadline, and writes a system audit for each archive. Listings without a deadline are flagged for admin/HQ review at 60 days. Settings `opportunities.closingSoonDays` (7) and `opportunities.autoArchiveDays` (14) control the thresholds; migration 0033 preserves any value previously stored under the old archive setting key. The student closing-soon filter uses the same setting. Campus admin and HQ lists and details show lifecycle/review state. The `opportunities` ListDefinition provides scoped CSV exports; campus admins receive their own listings and published HQ listings targeted to their campus, while HQ can export across campuses.

IST boundary, custom-threshold, idempotence, system-audit, scoped export count/CSV, and student-filter tests pass. The admin desktop and 390 px browser journeys passed in isolation, including the review badge and CSV download. Guarded DB-CHECKS passed the local reset, migration, DEMO seed and **108 files / 1,172 tests**. CHECKS passed format, lint, typecheck, **108 files / 1,172 tests**, and web/worker builds. Full E2E passed **138 with two established skips** in **9.4 minutes**. AUTHZ passed **15/15**. Migration recovery: 0033 is additive; retain lifecycle, review, settings and audit data on application rollback and use a reviewed forward migration for corrections. No dependency, commit, push, deployment, non-local database operation or ingestion code was added. Phase 18 remains IN PROGRESS until the final audit.

**Prompt 18.3 complete; AC-OPP-01, AC-OPP-05 and AC-OPP-06 pass.** `/app/opportunities` and the five category routes provide published, campus-targeted listings ordered by deadline, 12-row pagination, all plan §11.6 filters, full-text plus trigram keyword search, and a responsive filter sheet. Cards show deadline countdown, compensation, mode/location, eligibility and skills. The item route shows attribution, dates, metadata, safe external Apply link and bookmark toggle; `/app/opportunities/saved` lists saved visible items. "Matches my profile" reads only the roster campus, current-session year, and program-derived degree and branch; missing roster values match only unrestricted eligibility. The query does not use gender or age for matching. Age is a transient search input and is not persisted to a student profile or sent to analytics. Anonymous access redirects to login, and an item targeted only to another campus returns 404.

Integration fixtures test each filter, FTS and trigram search, pagination, visibility, anonymous denial, roster-only matching and bookmark persistence. Desktop and 390 px E2E cover the visible and hidden listings, safe Apply link, bookmark/saved flow, search, accessibility and horizontal overflow. Guarded DB-CHECKS reset/migrated/DEMO-seeded the disposable local database; after a navigation expectation update and a guarded `_test` reset/migration for an intermittent unrelated integration failure, the full suite passed **107 files / 1,169 tests**. Final combined CHECKS passed formatting, lint, typecheck, **107 files / 1,169 tests**, and web/worker builds. Full E2E passed **138 with two established skips** in **9.3 minutes**. AUTHZ passed **15/15**. No schema, seed, dependency, commit, push, deployment or non-local database operation was added in 18.3. Prompt 18.4 owns lifecycle and export; Phase 18 remains IN PROGRESS.

**Prompts 18.1 and 18.2 completed before 18.3.** Phase 17 PASS was reverified at kickoff. Prompt 18.2 adds the `opportunity`, `opportunity_target_campus`, and `opportunity_bookmark` tables through migrations 0031–0032. The schema includes source-ready nullable fields, manual-only origin, generated full-text vector, skills GIN and title/organiser trigram indexes, ownership/target constraints, and a campus-led target index. Server Zod and database checks cover HTTPS application links, date and compensation ordering, currency, ages, internship/job mode and paid status, gender eligibility and note, and required deadline timezone. No ingestion tables, adapters or jobs were added.

Campus admins can create, view, edit, publish, archive and delete only their campus-owned opportunities; the server fixes ownership and targeting to their grant and rejects body target tampering. HQ can manage all listings and select one campus, several campuses or all campuses. Both consoles show creator/updater attribution; all mutations use the authorization action layer and `opportunity.*` audits. AC-OPP-02 and AC-OPP-03 pass in integration and desktop/390 px browser tests. Route manifest, navigation and executable AUTHZ probes are registered.

Validation: guarded local DB-CHECKS reset/migrated/DEMO-seeded the disposable development database and the full test suite passed **106 files / 1,167 tests** after test expectation repairs. CHECKS passed formatting, lint, strict typecheck, **106 files / 1,167 tests**, and web/worker builds. The final full E2E rerun passed **136 tests with two established skips** in **9.7 minutes**. AUTHZ passed **15/15**. An earlier full E2E run had 134 pass, two skips and two Codeforces live-fetch failures; both affected traces passed in isolation and in the final full rerun. No dependency, commit, push, deployment or non-local DB operation was added.

Migration recovery: 0031–0032 are additive. On application rollback, leave opportunity rows, target/bookmark rows and audit history in place; use a reviewed forward migration for corrections. The `origin = 'manual'` CHECK must be widened only in the separately approved ingestion phase. The owner still needs to supply production program, degree and branch eligibility lists; development uses DEMO data.

### Phase 17: Student dashboard and quarterly snapshots (PASS, 2026-12-02)

**Prompts 17.1–17.5 PASS; P17-AC-1…5 met.** The member overview and `/app/me/readiness` read persisted Phase 16 scores through an own-student, cohort-scoped projector. Student responses contain batch rank/size and cohort averages, never campus or MSOT ranks. ScoreRing and AreaBar include text equivalents; the seven explanations show component marks and missing reasons. The overview includes existing-route next steps, work counts with a no-work empty state, nine assessment types, profile status and recent notifications. The detail route shows the full breakdown and an own-student snapshot timeline, with an honest empty state before the first snapshot. The existing `/app` Edit Profile link remains available for activation/onboarding flows.

Validation: CHECKS passed formatting, lint, typecheck, full Vitest suite, and web/worker builds; AUTHZ passed 15/15; E2E passed 130 with two established skips across desktop, mobile-390 and production. Focused component tests cover all seven missing-area states, score text equivalents and next-step destinations; authorization integration tests cover own-student projection, forbidden rank keys and another-student denial; new E2E resolves deep links on both viewports. No schema, seed or migration changed in 17.2, so DB-CHECKS are not applicable to this prompt. No new dependencies, commit, push, deployment or non-local database operation. The pre-existing uncommitted `e2e/codeforces-sync.spec.ts` cleanup fix from the 17.1 gate remains in the worktree.

**Prompt 17.3:** Migrations 0028–0030 add quarter labels, snapshot rows, status, immutable runtime writes, and a campus-led index. HQ can create a job after fresh authentication, browse and filter frozen rows, compare category movements and campus/batch score deltas, export a filtered `snapshot` CSV, and hide a completed snapshot with audit history. The job recomputes all active students with the captured active config, recomputes ranks, then freezes scores and cohort membership in one repeatable-read transaction. Student overview and detail now show own snapshot delta and history; the HQ home shows the quarter-end reminder in IST. Integration tests cover label/uniqueness, the config version, own-only deltas, immutability, and a concurrent score write during freeze. A browser journey creates two quarters, compares and exports them, and checks the student timeline at desktop and 390 px. DB-CHECKS passed the guarded local reset/migrate/DEMO seed and 103 files / 1,135 tests with a clean `_test` fixture database. CHECKS, full E2E and final AUTHZ results are recorded in this prompt's report.

**Prompt 17.4:** `/admin/readiness` shows a campus-scoped score distribution, batch category split, and follow-up list with category and batch filters plus missing-input reasons. `/hq/readiness` spans campuses and adds a campus filter. Admin and HQ student detail now include a Readiness tab with score, seven-area breakdown, cohort and campus ranks; HQ also receives MSOT rank. The `readiness` ListDefinition exports the same unpaginated filtered rows, with MSOT rank restricted to HQ. Integration tests verify a campus admin sees only four local fixture students, HQ sees five across campuses, cross-campus filtering yields no admin rows, out-of-campus detail is denied, and CSV row counts and columns match scope. Targeted desktop and 390 px E2E verify rendered scope, detail ranks, export, accessibility and no overflow. CHECKS passed format, lint, typecheck, **104 files / 1,137 tests**, and web/worker builds; E2E passed **134 with two established skips**; AUTHZ passed **15/15**. No schema or seed changed in 17.4, so DB-CHECKS were not required. No new dependencies, commit, push, deployment or non-local database operation.

**Final audit:** Category movement matrices now include campus and batch groups alongside the global matrix. A desktop and 390 px browser trace submitted a DEMO student's project from a dashboard next step, verified it as a campus reviewer, observed a higher score, froze 2026-Q3 and 2026-Q4 through HQ, and checked student delta, timeline, comparison and CSV. A student reading another student's readiness, a campus admin creating a snapshot, and runtime snapshot edits are denied. Guarded local DB-CHECKS passed migration, DEMO seed and **104 files / 1,137 tests**. CHECKS passed format, lint, strict typecheck, **104 files / 1,137 tests**, and web/worker builds. AUTHZ passed **15/15**. Full E2E passed **134 with two established skips** in **8.6 minutes**. No report/PDF implementation, dependency, commit, push, deployment or non-local database operation was added.

**OQ-14:** Snapshots remain manually created by HQ with quarter-end reminders. HQ must name the snapshot schedule owner and operations/backup owner before Phase 25 release readiness; this does not block Phase 18.

Validation note: An intermediate CHECKS rerun failed seven unrelated integration tests after a long timeout; inspection found a leftover fixture in the disposable `_test` database. The guarded local `_test` reset and migration followed by the complete CHECKS rerun passed 1,137/1,137 tests and both builds. No application code was changed for those failures.

### Phase 16: Readiness engine, configuration and ranks (PASS, 2026-12-01)

**Prompts 16.1–16.6 PASS.** The final audit verified P16-AC-1…6 and repaired action-specific next-step gains, Asia/Kolkata scoring dates for scheduled jobs and previews, and saving unsaved HQ edits before full preview or activation. RDY-GOLD-01 and every §13.3 edge case pass exactly; the pure engine suite is **15/15**. The integrated project verification test matches the previewed area/total/category, and the HQ test traces edited weights through preview, activation, all-student recomputation and updated ranks. Campus-admin config mutations are denied by AUTHZ; the readiness read policy denies a student access to another student's score, and no student score DTO or `msot_rank` projection exists yet.

Final audit validation: guarded DB-CHECKS reset/migrated/DEMO-seeded the disposable test database, then reset/migrated it for fixtures and passed **101 files / 1,117 tests** before the audit repairs. Final CHECKS passed formatting, lint, strict typecheck, **101 files / 1,122 tests**, and web/worker builds after the repairs. AUTHZ passed **15/15**. E2E passed **128 with two established skips** in **8.2 minutes**. The local worker's `readiness.recompute.all` wrote 300 temporarily active DEMO scores in **1.272 s**; a worker ranks job updated all 300 in **0.011 s**, with the scheduled enqueue set five minutes ahead. The 300 DEMO rows were restored to `invited`, cleanup recomputation removed the temporary scores, and the current-score table returned to zero rows. Formula-duplication, TODO, secret-path and dashboard/snapshot UI scans were clear. See [16.6 final audit](docs/reports/phase-16-prompt-16.6.md). OQ-13 continues to use the v1 defaults until HQ activates a changed version. No owner input blocks Phase 17; no commit, push, deployment or non-local DB operation was performed.

Prompts 16.1–16.5 are complete. The pure scoring engine and exact golden tests from 16.2 are in `packages/core/src/scoring`. Prompt 16.3 adds versioned configuration, active-v1 bootstrap, HQ draft editor and sample/full previews, fresh-auth activation with before/after audit, queued recomputation, and campus-admin read-only weights. Prompt 16.4 adds verified-only input loading, current-score persistence, event-driven and nightly recompute jobs, input-hash short-circuit, competition ranks and the dashboard updating flag. Prompt 16.5 verifies every named input-change enqueue and adds the server-calculated verification impact preview. OQ-13 uses the v1 defaults until HQ changes them.

Prompt 16.3 validation: guarded DB reset/migrate/DEMO-seed then reset/migrate before fixture tests; production bootstrap seed passed. CHECKS passed format, lint, typecheck, **100 files / 1,107 tests**, and build. AUTHZ passed **15/15**. Full E2E passed **126 tests with 2 established skips** (8.4 minutes), including desktop/390 px scoring configuration and worker-backed full preview. AC-RDY-04 rejects total weights other than 100 in UI and server; integration asserts one active version and `scoring.config_activate` audit. See [16.3 report](docs/reports/phase-16-prompt-16.3.md). **Prompt 16.4 READY. Phase 16 is not PASS.**

Prompt 16.4 validation: guarded DB-CHECKS passed after updating the schema inventory for `readiness_score_current`. Final CHECKS passed format, lint, typecheck, **101 files / 1,115 tests**, and web/worker builds. Full E2E passed **128 tests with 2 established skips** (8.9 minutes). AC-OSS-04, verified-only loader cases, input-hash short-circuit and competition ranks with ties/inactive exclusion pass. See [16.4 report](docs/reports/phase-16-prompt-16.4.md). **Prompt 16.5 READY. Phase 16 is not PASS.**

Prompt 16.5 validation: AC-RDY-02 proves pending work leaves scores unchanged and approval equals the previewed delta; AC-RDY-05 proves threshold changes take effect after activation. Each named input source has a queued-job assertion. Guarded DB-CHECKS and final CHECKS passed **101 files / 1,117 tests**, formatting, lint, typecheck and builds. AUTHZ passed **15/15**. Full E2E passed **128 tests with 2 established skips** (8.3 minutes), including desktop and 390 px review previews. See [16.5 report](docs/reports/phase-16-prompt-16.5.md). **Prompt 16.6 READY. Phase 16 is not PASS.**

### Phase 15: Academic records and assessment scores (PASS, 2026-12-01)

**Prompts 15.1–15.6 PASS.** The final audit re-read the Phase 15 requirements, inspected the full tracked/untracked diff and repaired the assessment-configuration audit to retain previous and resulting maximum/setting values. Academic data is Super-Admin-only for mutation, with per-cell old/new grid/import audit rows, strict schema constraints and Super-Admin import contracts. The nine assessment types seed through `seed:prod-bootstrap`; scores are unique per student/type/date, retain `max_score_at_entry`, and select latest by date then update time. OQ-21 is enabled by default: own-campus campus admins may enter assessment scores while HQ leaves `assessments.campusAdminEntry` true. OQ-11 is confirmed yes: a student sees only their own read-only academic record.

Academic visibility is projected at the DAL: staff campus admins receive summary only; Presidents/VPs receive no classmates' academic record; students and HQ receive their permitted detail. The audit trace covers HQ grid/import entry, a campus admin's same-day aptitude upsert plus later history, student self view, every academic/import/assessment-maximum mutation denied to `caG` and `presG` without database change, cross-campus assessment 404, peer academic read denial and anonymous denial. No academic edit UI exists in `/admin`, no TODOs or real academic fixtures were found, and no readiness computation was added beyond `AcademicChangeEvent`.

Final validation: guarded DB-CHECKS reset/migrated/DEMO-seeded/bootstraped the disposable test database and verified all nine types/maxima, then reset/migrated it for fixtures. CHECKS passed format, lint, strict types, web/worker build and **97 files / 1,091 tests**. AUTHZ passed **15/15**. Isolated CI E2E passed **124 / 126**, with the **2 established mobile-gallery skips**, in 8.3 minutes. No dependency, commit, push, deployment or non-local database operation. Phase 16 input contracts for latest assessments, nullable CGPA/backlogs and the MST/UT window are in `PHASE_HANDOFF.md`. [15.6 final audit](docs/reports/phase-15-prompt-15.6.md).

Prompt 15.5 adds scoped, field-projected academic reads and read-only academic record surfaces. Staff campus admins see CGPA, active backlogs and attendance for own-campus students; student officers see no academic record; students and Super Admins see their permitted full own/detail data. HQ detail includes the marks-grid link. The core enforcement suite denies every registered academic/import/assessment-maximum mutation to `caG` and `presG` with no domain-data change; peer and cross-campus reads are denied. CHECKS pass: format, lint, typecheck, **97 files / 1,090 tests**, build; guarded DB reset/migrate/seed/bootstrap then reset/migrate passed; AUTHZ **15/15**. New academic read E2E passed; corrected CRUD regression **4/4** and production E2E **12/12** passed when run in isolation. Full E2E exercised **126 cases** but was not green (**109 passed, 2 skips, 15 failed**) because a full-run production server exited before the production project, mobile live Codeforces canary reported degraded provider health, and two now-fixed CRUD expectations omitted the new tab. Preserve the E2E qualification for audit. Prompt 15.5 completion gate passes: **Prompt 15.6 READY**. [15.5 report](docs/reports/phase-15-prompt-15.5.md).

Prompt 15.4 implements migration 0025 (assessment types/scores), nine bootstrap defaults, HQ-editable campus-admin entry setting, scoped entry grids, same-day upserts with preserved historical maxima, latest-by-date reads, transactional assessment import and per-change/delete audits. Six new integration tests cover AC-RDY-07, normalization, constraints, invalid/stale imports, rollback, bootstrap idempotence and authorization/setting denials. CHECKS: **96 files / 1,087 tests**, formatting, lint, typecheck and builds pass. Guarded DB checks and schema consistency pass; AUTHZ **14/14**; focused assessment E2E **2/2**. An activation test race was repaired; both activation journeys now pass. Latest full E2E: **120 passed, 2 established skips, 2 failed worker cases**; those desktop Codeforces/job-retry cases passed on targeted diagnostic rerun (**2/2**, 44.5s). All 122 non-skipped cases have a passing latest result; the full invocation itself was not green. Their transient cause remains unestablished and must be retained for final audit. **Prompt 15.5 READY**: AC-RDY-07 and setting gating pass. [15.4 report](docs/reports/phase-15-prompt-15.4.md).

Prompt 15.3 delivers Summary, Semester and MST/UT import contracts, persisted import context (migration 0024), HQ upload/preview/fresh-auth confirm, atomic apply and per-cell import audits. Roster summary academic columns are Super Admin only; campus-admin header rejection occurs before row processing. Academic job details and reports are hidden from campus admins. AC-IMP-03, preview diffs, stale-preview denial, roster-plus-academic rollback and per-change audits pass. The browser hang was an exact-label selector mismatch, repaired with combobox role/name locators and a 15-second action timeout; streamed not-found pages are checked by rendered denial plus an HTTP 404 report request.

Completion validation on December 1: CHECKS passed format, lint, typecheck, **95 files / 1,080 tests**, web/worker build; guarded DB reset/migrate/seed then reset/migrate and **1,080 tests** passed; AUTHZ **14/14**; full E2E **120 passed / 2 established skips** in 8.1 minutes. Academic import desktop/mobile journeys passed in **13.3s / 6.8s**, retaining all variants and nine cell-audit assertions. Schema generation reports no drift and Drizzle consistency passes. **Prompt 15.4 READY**. See [15.3 report](docs/reports/phase-15-prompt-15.3.md). No owner input blocks this prompt. Preserve additive import context and audits on rollback; use forward repair. Current branch is `phase-15-progress` at `563bfb3`; completion changes remain uncommitted.

Prompt 15.1 reverified Phase 14 PASS at `main@76845c4`. Prompt 15.2 delivers migration 0023 (academic profile, semester results and internal assessments), HQ-only grid and actions, keyboard/paste editing, diff review, fresh-auth atomic save, optimistic conflict detection, per-cell audits and history. Nullable-subject internal entries use a NULL-safe unique key. The Phase 16 extension is a typed change event only; no readiness calculation or job is wired.

Validation: guarded test-database reset/migrate/DEMO seed, followed by a reset/migrate to remove fixture collisions, passed **94 files / 1,075 tests**. CHECKS passed formatting, lint, strict TypeScript, **1,075 tests**, and web/worker builds. AUTHZ passed **14/14** with real HQ-only save/history probes. Focused E2E passed **2/2**; full E2E passed **118 / 120 with two established mobile gallery skips** in 7.6 minutes. Migration generation reports no drift; Drizzle consistency and whitespace checks pass. [15.2 report](docs/reports/phase-15-prompt-15.2.md).

OQ-21: campus admins may enter their own campus's assessments by default (HQ switch delivered in 15.4). OQ-11: students see their own academics read-only. Neither blocks. Tiered reads and the final audit remain pending, so Phase 15 is not PASS.

Recovery: retain the additive tables and academic audit history on application rollback; use a reviewed forward repair. Never drop populated academic tables or rewrite applied migration 0023. Only the guarded disposable test database was reset; development received an additive migration for browser validation.

### Phase 14: Manual platform stats and programming leaderboards (PASS, 2026-11-30)

**Prompts 14.1–14.5 PASS.** Prompt 14.1 reverified the Phase 13 gate at `main` / `76845c4` and recorded OQ-06 as manual only. No written owner approval exists for automated LeetCode or CodeChef, so no automated adapter, feature flag, provider endpoint or derived CodeChef star-band setting was added.

14.2 adds migration 0021 and the strict per-platform manual-stat schemas. Linked students can submit LeetCode E/M/H with optional contest fields/badge, CodeChef rating/highest/contests/solved/self-reported stars, and GFG solved totals from `/app/me/profile`. Evidence always comes from the stored canonical profile URL. One pending row per student/platform is shown as “Self-reported · pending”; submission changes only sync state and never writes pending values into `coding_metrics_current`.

The registered `platform_stats` queue adapter renders submitted fields and the canonical profile through `SafeExternalLink`. Campus-scoped audited review verifies into `coding_metrics_current` with `source=manual`, reviewer and `as_of`, or rejects with a required reason and notification. Unsupported streak, calendar and global-rank fields remain NULL with `field_availability=not_available`. The daily maintenance job applies the configured 45-day manual threshold and creates idempotent reminders once per 30-day age bucket. The worker queue is `sync.manual_stats.maintenance`.

Validation on 2026-11-30: CHECKS passed (**89 files / 1,061 tests**, strict types, lint, formatting, web/worker production builds); guarded DB-CHECKS reset/migrated/seeded 300 DEMO students and repeated **89 files / 1,061 tests**; AUTHZ passed **14/14**, including another-campus review returning 404. The three new integration scenarios prove submit → queue → verify → metrics, rejection/notification, pending-value exclusion, configurable stale transition and reminder deduplication. E2E was not requested by Prompt 14.2 and remains part of later Phase 14 UI gates. No dependency, commit, push, deployment or non-local database operation. [14.2 report](docs/reports/phase-14-prompt-14.2.md).

14.3 adds the member programming area and one-query leaderboard DAL for LeetCode, Codeforces and CodeChef. `/app/programming` redirects to LeetCode. Cohort scope is the default, with the configured campus/all widening supported only through the branded server scope; query-string campus/batch tampering is ignored. Active students only, competition ranks, documented secondary ordering, stable display ordering, NULL-unranked semantics, not-linked-last placement, own-row pinning, per-platform filters/sorts, 50-row pages, explicit data-state badges and a temporary accessible stats drawer all pass. The shared member policy now requests student context so a dual-role President cannot widen their member leaderboard through an admin grant.

Prompt 14.3 validation: CHECKS and guarded DB-CHECKS passed (**91 files / 1,066 tests**); production build includes `/app/programming` and `/app/programming/[platform]`; AUTHZ passed **14/14**; full E2E passed **112/114 with two established mobile gallery skips** in 7.2 minutes. New DAL tests prove competition ties, rank gaps, platform-specific defaults, genuine zero versus NULL, active-only scope, setting-based widening and tamper resistance. DOM tests prove every data-state label and drawer accessibility. Desktop and 390 px journeys pass AC-CP-01…03, axe and overflow checks. No dependency, schema change, automated provider request, commit, push, deployment or non-local database operation was added in 14.3. [14.3 report](docs/reports/phase-14-prompt-14.3.md).

14.4 reuses the shared leaderboard SQL for campus-admin and HQ rankings. Campus admins are fixed to their campus with batch filtering; HQ can select any active campus/batch or all campuses. The three registered CSV lists (`rankings.leetcode`, `rankings.codeforces`, `rankings.codechef`) ignore pagination and export the full filtered authorized set. Admin/HQ student detail now includes a Coding tab with per-platform metrics, data state, source, verifier and as-of time. Migration 0022 adds the weekly-history idempotency key, and the worker runs `snapshot.coding_metrics.weekly` at Monday 02:00 Asia/Kolkata with a deterministic IST week boundary.

Prompt 14.4 validation: guarded DB-CHECKS passed through migration 0022 and **92 files / 1,069 tests**; CHECKS passed formatting, lint, strict types, the same **1,069 tests**, worker build and Next production build; AUTHZ passed **14/14** after one transient contention timeout was isolated and the exact command reran cleanly; full E2E passed **116 / 118 with two established mobile gallery skips** in 7.3 minutes. New tests prove campus/HQ scope, another-campus denial, batch filtering, a 55-row full filtered CSV from page 2, and weekly retry/next-week behavior. Desktop and 390 px ranking/Coding journeys pass axe and overflow checks. The audit repaired one outdated CRUD tab-list expectation. No dependency, automated provider request, commit, push, deployment or non-local database operation was added. [14.4 report](docs/reports/phase-14-prompt-14.4.md).

Prompt 14.5 re-read every Phase 14 criterion, inspected the complete tracked and untracked diff, and strengthened the acceptance trace. One integration path now proves self-report → pending excluded → campus verification → manual metrics → leaderboard → CSV, while separate assertions prove Codeforces metrics enter through `recordAdapterResult` with `source=api` and a 46-day manual row reaches the leaderboard as `stale`. Denials cover another cohort, another campus, anonymous routes and a student requesting `rankings.leetcode` CSV. Provider scans found no forbidden endpoint literals in implementation files; metric NULLs remain unavailable rather than zero; changed implementation files contain no deferred-work markers, secrets, readiness computation or directory work.

Final validation on 2026-11-30: the exact DB-CHECKS command reset the local development database, migrated through 0022, seeded 300 DEMO students and passed **92 files / 1,069 tests**. That reset removed the prior live GitHub OAuth row; Phase 12's durable report remains historical evidence, not current local state. CHECKS passed formatting, lint, strict types, the same **1,069 tests**, worker build and Next production build. AUTHZ passed **14/14**. The final full E2E run passed **116 / 118 with two established mobile gallery skips** in 7.4 minutes. The audit repaired a pre-existing live Codeforces full-suite timeout: the first provider job needed 1.2 minutes, so its queue/provider bound is now 120 seconds while retaining real API, worker, persistence, simulated-503 and canary assertions; an outage still fails under the 240-second test cap. [14.5 final audit](docs/reports/phase-14-prompt-14.5.md).

Migration recovery: retain the additive submission/history data and unique history index on application rollback; stop/drain `sync.manual_stats.maintenance` and `snapshot.coding_metrics.weekly`, then use a reviewed forward repair. On an empty disposable database only, 0022 can be reversed with `DROP INDEX coding_metrics_history_weekly_key`; 0021 can be reversed with `DROP TABLE manual_stat_submission` followed by `DROP TYPE manual_stat_submission_status`. No commit, push, deployment or non-local database operation was performed. **Phase 15 is READY.**

### Phase 13: Work items, verification queue and notifications (PASS, 2026-11-29)

**Prompts 13.1–13.5 PASS.** Prompt 13.1 reverified Phase 12; the clean baseline was `main` at `3b89bf0`. The final audit repaired browser test isolation and verified every P13-AC criterion.

Delivered all eight §9.6 tables in additive migration 0019, required URL/field constraints and queue indexes, reviewer-not-owner/current-version and subtype triggers, and campus propagation on student transfer. `@campus-msot/core/work` exposes a pure state machine, strict input schemas, seven audited mutation actions and a scoped projected reader. Student locks serialize limits, reviews and corrections. Original verified work remains current until correction approval; replacement uses `archived_at`, while non-verified deletion uses `deleted_at`. Pending/rejected work and private notes are excluded from peer projections; self projections never include private notes. Limits are 20 projects / 50 achievements / 50 certificates.

13.2 validation on 2026-11-29: format, lint, strict types, web/worker builds and DB reset/migrate/DEMO seed passed. Full suite: **85 files / 1,048 tests passed** (82 new tests); standalone AUTHZ **13/13 passed** with all seven work actions executed across nine actors. Both logical transition and SQL constraint gates pass, including correction outcomes, audit rollback and concurrent create/review/correction races. The existing schema-inventory test now includes the eight authorized tables. No UI changed in 13.2; its E2E gate was deferred to 13.3, now completed below.

DB-CHECKS used the supported disposable `--test` target, then reset/migrated that test DB again before fixture-based tests. The local development DB was migrated without reset and retains the real GitHub OAuth verification. No dependencies, commit, push, deployment or non-local DB operation. Migration rollback means retaining additive tables/history and using a reviewed forward repair; do not drop populated work tables.

13.3 implements My Work list/new/detail routes, six links-only forms, grouped counts and kind filters, student review history, edit/resubmit, withdraw, non-verified soft deletion, correction versions and responsive loading/error/empty states. Added atomic create-and-submit and own-scope listing. G1 work tests 82/82; final full suite **86 files / 1,053 tests passed**, standalone AUTHZ **14/14**, format/lint/types/web+worker build and guarded test DB reset/migrate/seed pass. Full E2E: **110 passed / two existing mobile gallery skips** (6.9 minutes). Both My Work viewports pass AC-PROF-02/03 and actual peer/deleted HTTP 404 checks; no Phase 13 tests skipped. Dropdown preservation and pre-stream ownership checks were fixed during verification. Screenshots inspected; axe/overflow checks pass. No work-test fixture users remain; the development DB and real OAuth verification are preserved. [13.3 report](docs/reports/phase-13-prompt-13.3.md).

13.4 adds scoped admin/HQ queues, the pluggable QueueItemKind registry, kind controls and review history, atomic decision notifications and worker email, member bell/list/read action, console student tabs and verification CSV. Migration 0020 adds notification recipient indexes and deduplication/delivery markers. OQ-13 remains pending but non-blocking; `review.mentorRubric` defaults to “Draft rubric, pending HQ approval”. Final validation: guarded DB-CHECKS and schema-drift check passed; CHECKS passed **88 files / 1,058 tests**; AUTHZ **14/14**; E2E **110 passed / 2 established mobile gallery skips** (7.2 minutes). Both correction outcomes, all requested denials, private-note isolation, links-only forms, empty states, 390 px layout and no-scope scans pass. Browser test fixtures now use isolated test IPs so the authentication rate limit cannot leak between interrupted local runs. No impact preview, manual statistics, uploads, dependency, commit or deployment was added. [13.4 report](docs/reports/phase-13-prompt-13.4.md), [13.5 audit](docs/reports/phase-13-prompt-13.5.md). [Schema report and API/recovery details](docs/reports/phase-13-prompt-13.2.md).

### Phase 12: GitHub integration and Open Source Tracker (PASS, 2026-11-28)

The credential blocker is resolved. `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET` and `GITHUB_SYNC_TOKEN` are present locally; no secret values are recorded. Owner-approved accounts: `rishav-raj-genx`, `Divyanshgupta2580`. Owner completed real no-scope OAuth for `rishav-raj-genx` on 2026-11-28; the DB stores ID/login/verification time and zero GitHub tokens.

Prompts 12.2–12.5 are implemented: custom OAuth/state/PKCE/unlink/audits; migrations 0016–0018; authenticated GraphQL/REST sync and worker/canary; versioned policy/classification/metrics; student/admin/HQ tracker, detail/chart, disqualification, student tab and scoped Phase 8 CSV lists. No readiness scoring or directory work was added.

Live initial/incremental worker syncs: `rishav-raj-genx` 53 distinct PRs, 874 contributions, 0 restricted; `Divyanshgupta2580` 24 distinct PRs, 681 contributions, 192 restricted. Incremental runs leave the PR totals unchanged without duplicates. The first account is ownership verified (51 qualifying, 24 merged external verified); the second remains unverified and its PRs do not qualify. [Durable live evidence](docs/reports/phase-12-live-sync.json).

Final validation: DB reset/migrate/DEMO seed and CHECKS exit 0; **82 files / 966 tests**; generated AUTHZ **13/13**, including a run with all GitHub credential variables blank; broad E2E **108 passed / two existing gallery skips** (6.3 minutes). Both live Codeforces traces pass. Desktop/mobile OSS traces pass; no Phase 12 test is skipped. The compiled worker's final incremental sync and real GitHub canary passed, followed by heartbeat and graceful shutdown. DB/log/file scans found no persisted GitHub tokens or exposed credentials; private repository rows 0, active policies 1, public tables 39. Whitespace and JSON checks pass.

| Prompt | Final result / evidence                                                                                                     |
| ------ | --------------------------------------------------------------------------------------------------------------------------- |
| 12.1   | Phase 11 reverified; local OAuth variables and sync token present; both account approvals retained.                         |
| 12.2   | Real owner OAuth for `rishav-raj-genx`; no token stored. Mock exchange/state/mismatch/conflict/unlink and audit tests pass. |
| 12.3   | Real two-account sync/fixtures; 2,500-result split, pagination, error mapping and repeated-sync dedup tests pass.           |
| 12.4   | Rules 1–9 / AC-OSS-03 and metric/reclassification tests pass.                                                               |
| 12.5   | AC-OSS-01/02; scoped tracker/detail/admin/HQ/exports, desktop and mobile mutation trace pass.                               |
| 12.6   | All P12-AC-1…6 pass; report and Phase 16 metric handoff complete.                                                           |

**Credential setup per environment:** create a dedicated no-scope OAuth App for each environment. Local callback: `http://localhost:3000/api/v1/integrations/github/callback`; staging/production callback: that environment's HTTPS `APP_BASE_URL` plus `/api/v1/integrations/github/callback`. Store `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET` and either `GITHUB_SYNC_TOKEN` (tested public-read path) or all of `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_INSTALLATION_ID` only in `.env`/environment secrets. App variables are optional when the sync token is selected. Register/rotate and live-validate each environment before deployment; full steps and official sources are in the linked audit. No deployment was performed.

[Full audit and credential setup per environment](docs/reports/phase-12-prompt-12.6.md). Retain additive schema/PR/policy data on application rollback; stop/drain affected queues and use reviewed forward repairs. Never reset the local DB after owner verification without intentionally repeating it. No deployment or commit performed. **Phase 13 is READY. No local owner input remains.**

### Phase 11: Integration framework, worker and Codeforces (PASS, 2026-11-28)

| Prompt | Result          | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------ | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 11.1   | READY           | Phase 10 reverified in this chat: CHECKS and DB-CHECKS 69 files / 872 tests, AUTHZ 13/13, E2E 100 passed / 2 existing skips. Branch and HEAD matched the handoff; no files changed during kickoff. Read the required plan sections, ADRs and official Codeforces API help. Registry pg-boss version: 12.40.0.                                                                                                                                                                                                                                                                                                                                                                         |
| 11.2   | Complete        | Five real PostgreSQL worker tests pass, including retries, queued/active singleton prevention, transactional rollback, conflicting rerun recovery and Mailpit delivery. HQ jobs, action/route AUTHZ and desktop/390 px browser journeys pass.                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 11.3   | Complete        | 11.2 re-verified first (DB-CHECKS exit 0; CHECKS 70 files / 877 tests; AUTHZ 13/13). Delivered: migration `0014` (`platform_sync_state`, `coding_metrics_current`, `coding_metrics_history`, `adapter_health`), `@campus-msot/integrations` (HTTP client, `PlatformAdapter`/`AdapterResult`, sync-state machine, DataState mapping, canary convention), `@campus-msot/core/sync` (persistence, stale sweep, canary outcome), `sync.stale_sweep` job, shared mapping in `DataStateBadge`, adapter health on `/hq/jobs`. DB-CHECKS exit 0; CHECKS 73 files / 902 tests; AUTHZ 13/13; drizzle-kit check ok; live worker probe registered `sync.stale_sweep` (`5 * * * *`, Asia/Kolkata). |
| 11.4   | Complete        | Official Codeforces adapter, global limiter, transactional batch/detail/canary jobs, link validation, own profile card, audited/scoped rolling-hour resync, first-sync/handle lifecycle. Real API run: 32 responses for tourist and MikeMirzayanov; real final full-method worker canary healthy. CHECKS and DB-CHECKS 76 files / 928 tests; AUTHZ 13/13; E2E 104 passed / 2 existing skips. See [full evidence and actual stdout](docs/reports/phase-11-prompt-11.4.md).                                                                                                                                                                                                             |
| 11.5   | Complete / PASS | Full diff and P11-AC-1…6 audit; repaired all-queue HQ re-run, runtime HTTP logging, superseded-attempt persistence and retry user-info freshness. CHECKS / DB-CHECKS: 76 files / 931 tests each; AUTHZ 13/13; E2E 106 passed / 2 existing gallery skips. Both desktop/mobile real link → sync → Updated → simulated failure retaining old values → real canary traces passed. Schedules/heartbeat and graceful worker shutdown observed; no secrets, later-phase implementation or commits. [Final report with exact live stdout](docs/reports/phase-11-prompt-11.5.md).                                                                                                              |

**Prompt 11.4 evidence and recovery:** [Complete report](docs/reports/phase-11-prompt-11.4.md), including verbatim live stdout, failure/repair evidence, final gate counts, dependency rationale and migration recovery. Migration 0015 expands current/history metrics with max rank and last contest delta, plus per-account accepted-key cursors and a shared provider clock. Retain these additive structures on code rollback; stop/drain Codeforces jobs first. Only disposable local databases were reset. All work remains uncommitted on main; no staging, push, deployment or non-local DB operation. **Historical 11.4 handoff: superseded by the passing 11.5 audit below.**

**Final audit evidence and readiness:** [Prompt 11.5 report](docs/reports/phase-11-prompt-11.5.md) contains repairs, regression/failure history, P11-AC-1…6 evidence, original 32-response live recording stdout, both current live browser outputs, canary health and persisted IST schedules/worker shutdown. No failing check was waived. The two skips are existing duplicate mobile gallery scenarios; Phase 11 browser coverage passed on both projects. NULL ratings display “Not available”; genuine zero contests stay zero. Last-good values/cursor/timestamps survive the simulated 503. The full suite covers rejected forged student targets, another-campus admin 404, scoped quotas/audits and non-Super Admin HQ denial.

**Final setup/recovery:** only guarded disposable dev reset, migrate and DEMO seed; no audit migration. Retain additive 0013–0015 schema and history/cursors on application rollback; stop/drain affected queues first. Runtime remains DML-only. No external dependency added by 11.5 (one existing workspace dev reference). All inherited changes remain unstaged/uncommitted. No owner input blocks Phase 11. **Ready for Phase 12 in a new chat**, subject to its own GitHub credential/ownership prerequisites; no Phase 12 work has started.

**Delivered in Prompt 11.2:**

- `packages/db/src/jobs.ts`: pg-boss schema migration through the existing owner-only migration entry point, explicit `email.send` creation and runtime DML grants. The guarded disposable reset now clears queue storage too. Runtime processes disable schema creation/migration and automatic reindex DDL.
- `packages/core/src/jobs`: a transaction-bound `enqueue(tx, "email.send", data)` using `fromDrizzle`; validated ID-only payloads; keyed exclusive queues; four retries after the initial attempt; 30-second base backoff, 30-minute cap; a typed registration convention with optional Asia/Kolkata cron and terminal-handler failure callback. Returned `null` means a duplicate was rejected.
- `apps/worker`: compiled production bootstrap, registration, structured safe logs, 15-second persisted heartbeat, bounded graceful shutdown and repeated-signal handling. Live child probes exited 0 with `worker.started`, `worker.shutdown`, `worker.stopped`; a longer probe also observed `worker.heartbeat`. Final Playwright teardown persisted `stopped_at`.
- Bulk activation now enqueues at most 500 per request and keeps the five-runs-per-admin/hour limit. The existing import action/report contract distinguishes `queued`, `sent`, `failed`, `rate_limited`, `skipped`; it never claims delivery at enqueue time. The worker locks and rechecks the row/student, uses the Phase 6 token/mail flow, preserves recorded successes, and skips students no longer eligible or transferred away.
- `/hq/jobs`: Super Admin policy plus branded scope, queue counts by state, bounded recent runs and a separate recent-failure list, worker heartbeat states, safe reasons, audited failed-job reruns, loading/error/empty states and the truthful "No adapters registered" placeholder. Rerun conflicts become a form error without poisoning the transaction. Queue scrolling is keyboard accessible at 390 px.
- AUTHZ manifest/matrix/probes, HQ navigation, queued-import browser assertions, a jobs E2E journey, worker-aware Playwright lifecycle and local-service CI setup. Hosted CI was not executed in this uncommitted session.

**Actual command evidence:**

| Command                                                                       | Result                                                                                                                                                                                                                              |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docker compose up -d`                                                        | Postgres and Mailpit running.                                                                                                                                                                                                       |
| `pnpm db:reset:local && pnpm db:migrate && pnpm db:seed:dev && pnpm test`     | Exit 0; fresh local dev schema including 0013 and pg-boss, 300 DEMO students; 70 files / 876 tests passed. The additional rerun-conflict regression was added afterwards and is included in the 877-test final CHECKS result below. |
| `pnpm db:reset:local --test`                                                  | Exit 0; guarded fresh test schema; subsequent test global setup rebuilt application and pg-boss storage successfully.                                                                                                               |
| `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build` | Final exit 0; 70 files / 877 tests; web and worker builds pass.                                                                                                                                                                     |
| `pnpm test:authz`                                                             | Exit 0; 13/13, including real `jobs.retry` probes and the `/hq/jobs` loader across the nine canonical viewers.                                                                                                                      |
| `pnpm e2e`                                                                    | Exit 0; 102 passed, 2 existing duplicate mobile-gallery skips; desktop, 390 px and production. Both import journeys delivered 57 emails via the real worker and Mailpit before asserting report outcomes.                           |
| `pnpm e2e e2e/jobs.spec.ts`                                                   | Final post-shutdown-change exit 0; 2/2 desktop and mobile. Last worker heartbeat row has `stopped_at` set.                                                                                                                          |
| `pnpm -F @campus-msot/db exec drizzle-kit check`                              | Exit 0; migration metadata consistent.                                                                                                                                                                                              |
| Local hygiene                                                                 | `git diff --check` clean; no detected environment-secret values/private-key blocks in changed/untracked files. No commits, staging, pushes, deployments or non-local DB operations.                                                 |

**Dependencies and implementation decisions:** pg-boss **12.40.0** (MIT) implements ADR-0004 and was the current registry release checked at kickoff. Its maintained upstream documentation/types at that tag were used for queue policies, workers, transactions, schedules and retries. `@opentelemetry/api` **1.9.0** (Apache-2.0) satisfies its peer API; no telemetry SDK/exporter was added. Existing DB/auth/mail dependencies were made explicit in the worker because its production bundle externalizes third-party imports. Node minimum is now **22.12**, matching pg-boss; development/CI stay on Node 24. Sources: [pg-boss package](https://github.com/timgit/pg-boss/blob/12.40.0/package.json), [API docs](https://github.com/timgit/pg-boss/tree/12.40.0/docs/api), [OpenTelemetry API licence](https://github.com/open-telemetry/opentelemetry-js/blob/api/v1.9.0/api/LICENSE).

**Repairs and validation boundaries:** browser testing caught Next action metadata being rejected by the strict rerun schema, a missing keyboard focus target on the scroll container and a login-navigation race in the new test; these were repaired and rerun. Worker retry tests drive the actual Postgres retry state with pg-boss's test clock. Recorded SMTP success prevents ordinary replay, but a crash after SMTP acceptance and before DB commit can still duplicate mail; no exactly-once SMTP guarantee is claimed. Native manual rerun grants one extra attempt and is audited. No real production cron job is invented for the on-demand email queue; the schedule convention is exercised against Postgres.

**Migration/recovery:** `0013_amused_robbie_robertson.sql` adds the heartbeat table and expands the import-row outcome check; retain both when rolling application code back and drain email jobs before reverting queue-aware code. pg-boss storage is managed by the pinned library through `pnpm db:migrate`; do not drop operational queue data to roll back an application. Local reset remains guarded to disposable local dev/test databases only.

**Historical 11.2 scope/next gate (superseded by 11.5 above):** Prompt 11.2's singleton, retry and queued-email gate is met. The whole phase remains NOT PASS. `platform_sync_state`, metrics, the HTTP client, adapter health/canaries and Codeforces belong to 11.3–11.4. The onboarding first-sync hook remains intentionally unwired until 11.4. No owner input blocks Prompt 11.3.

### Phase 10: Onboarding gate and profile editing (PASS, 2026-11-27)

| Prompt | Result | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------ | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 10.1   | READY  | Phase 9 re-verified 2026-11-27: DB-CHECKS exit 0; CHECKS exit 0 (65 files / 775 tests, build ok); AUTHZ 11/11; E2E 98 passed, 2 skipped. git state matched the handoff.                                                                                                                                                                                                                                                                                                                                                                                               |
| 10.2   | Done   | `packages/core/src/profiles/normalize.ts` (+80 table-driven tests); `dal/external-accounts.ts` (+4 integration tests); migration `0011_handle_conflict.sql`; import handle columns (`imports.test.ts`, `imports.int.test.ts` handle test); `lib/handle-actions.ts` (`handle.link`, `handle.unlink`, `student.handle_correct` audited as `student.update`, `handle.conflict_resolve`); Profile-tab handles panel; matrix rows, `handle-probes.ts`, cross-campus 404 test. CHECKS exit 0 (67 files / 861 tests); AUTHZ 12/12; DB-CHECKS exit 0; `drizzle-kit check` ok. |

Prompts 10.3, 10.4 and 10.5 are complete. The rows above preserve the earlier kickoff and 10.2 evidence; final verification below supersedes those counts.

| Prompt | Result | Evidence                                                                                                                                                                                                                                                                                                                   |
| ------ | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 10.3   | Done   | `dal/onboarding.ts`, `onboarding-actions.ts`, `/app/onboarding`, `member-gate.ts`, viewer completeness and real member DAL gate; five onboarding integration tests plus incomplete-student AUTHZ cases. Activation and onboarding journeys pass on desktop and 390 px.                                                     |
| 10.4   | Done   | `/app/me/profile`; shared profile fields and member preview; `profiles/edit.ts` strict schema; four acceptance integration tests; registry-validated `field_visibility_override`; shared DB-backed save limit; late Codeforces addition and sharing changes persisted and verified in E2E. AC-PROF-01 and AC-AUTH-04 pass. |
| 10.5   | PASS   | Full regression gates below; source/diff and privacy review; redirect, handle-race and conflict-response privacy repairs; latest handoff written. No commits, pushes or deployment.                                                                                                                                        |

#### Acceptance evidence (P10-AC-1–6)

| Criterion | Result | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P10-AC-1  | PASS   | `profiles/normalize.test.ts`: 80 cases covering valid variants, canonical URLs, wrong platforms/paths, tracking removal and safe HTTPS resume/portfolio links. Codeforces validation is pattern-only in this phase.                                                                                                                                                                                                                                                                                                                                          |
| P10-AC-2  | PASS   | `dal/external-accounts.int.test.ts`: five tests cover uniqueness, history, unverified GitHub, conflict flags and scoped correction, including a real two-connection race. A losing claim keeps its prior accounts and GitHub mirror; batch changes roll back while the conflict flag persists.                                                                                                                                                                                                                                                               |
| P10-AC-3  | PASS   | Real required fields plus `profile_completed_at` open the gate; incomplete member DAL scopes throw `ProfileIncompleteError`; practice and settings remain open. Activation → onboarding → required links → optional skipped → `/app` passes in both browser projects. The typed first-sync hook has no fabricated queue behavior.                                                                                                                                                                                                                            |
| P10-AC-4  | PASS   | `apps/web/test/authz/profile.int.test.ts`: strict locked-field tampering leaves roster/profile/handle rows unchanged; Codeforces added after completion; member preview has no private keys/values; persisted opt-in, opt-out and narrowing; invalid widening refused; bio/skills/link limits; 30 saves, refusal of save 31, independent students and next-hour recovery. Onboarding and direct handle actions cannot bypass the shared limit. E2E covers save errors, reload persistence, sharing, accessibility, field geometry and screenshots at 390 px. |
| P10-AC-5  | PASS   | Import handle columns use the profile normalizers; the import integration test covers create/change/clear/conflict and apply. AUTHZ verifies audited own-campus correction and other-campus 404 with no account change.                                                                                                                                                                                                                                                                                                                                      |
| P10-AC-6  | PASS   | CHECKS, fresh DB-CHECKS, AUTHZ and complete E2E all pass, as recorded below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

#### Final commands and actual results

| Command                                                                       | Actual result                                                                                                                                                                                           |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docker compose up -d`                                                        | Local Postgres and Mailpit running/healthy.                                                                                                                                                             |
| `pnpm db:reset:local && pnpm db:migrate && pnpm db:seed:dev && pnpm test`     | Exit 0; disposable local dev DB recreated, migrations through 0012 applied, 300 DEMO students seeded; **69 files / 872 tests passed**.                                                                  |
| `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build` | Exit 0; **69 files / 872 tests passed**; web and worker builds pass; production route inventory includes onboarding and Edit Profile.                                                                   |
| `pnpm test:authz`                                                             | Exit 0; **13/13 tests passed**. The harness enforces complete coverage of registered actions/routes and exercises all nine viewer fixtures. Includes conflict-response forbidden-key regression.        |
| `pnpm e2e`                                                                    | Exit 0; **100 passed, 2 skipped**, desktop Chromium, mobile 390 px and production. The two existing skips run screenshot-all-widths and keyboard paths once on desktop; no acceptance test was skipped. |
| `pnpm -F @campus-msot/db exec drizzle-kit check`                              | Exit 0; migration metadata consistent.                                                                                                                                                                  |
| `git diff --check` and local secret scan                                      | No whitespace errors; no detected environment-secret values or private-key patterns in changed/untracked files. Only `.env.example` is tracked.                                                         |

#### Repairs, scope and recovery

- The initial 10.3 browser precheck failed on both viewports: Server Action forwarding could retain `x-pathname` from the originating page and leave onboarding blank. The member layout now checks identity, pages pass their own fixed route to `checkMemberZoneAccess`, and DAL scopes independently enforce completion. Both prechecks and final full journeys pass.
- Complete Edit Profile uses shared validators and one transaction for all fields/handles. Roster, academic, role, review and rating fields have no write controls; the strict server schema rejects injected fields. Placeholder managed values are explicitly unavailable, never fabricated.
- Sharing persists qualified registry keys; only narrowing or an explicit registry opt-in is accepted. Explicit narrowing takes precedence over the legacy resume boolean. Preview applies member projection to profile fields, campus association and platform links.
- Migration `0012_opposite_tarot.sql` expands the existing field-key constraint to accept underscores in qualified registry entities such as `student_profile.resumeUrl`; it changes no student data. **Recovery:** an application rollback may retain the expanded constraint. Do not restore the narrower constraint until any qualified keys incompatible with it have been migrated. Migration 0011's handle-conflict recovery is documented in its SQL; keep both additive changes when rolling application code back.
- All self-service profile save paths use one per-student fixed hourly bucket. Student row locking gives handle changes, completion and rate limiting a consistent lock order. Completion is serialized before invoking the first-sync hook.
- The final audit repaired a concurrent-handle partial-write path and removed the other student's holder identity/roll number from self-service conflict responses. Admin conflict resolution retains its scoped data.
- Parallel local E2E runs repeatedly reloaded shared dev pages and were interrupted. A full serial run then exposed two obsolete President dashboard assertions (98 passed, 2 failed, 2 existing skips). They now assert onboarding for an incomplete student; Playwright uses one worker locally, matching CI. The final standard `pnpm e2e` run passes 100/2.
- No dependencies added. No student file-upload controls/endpoints, GitHub OAuth, live platform fetching, member directory, later-phase features, TODOs or debug logging were added. The existing admin roster CSV upload remains in scope from Phase 9. DEMO/test data only. Existing non-failing pg deprecation and jsdom canvas warnings do not replace the real browser accessibility checks.
- Existing uncommitted Phase 9/10 work was retained and verified. No Git operations changed the index or history.

**Open issues / owner inputs:** none blocking Phase 10 or the Phase 11 kickoff. Production roster/domain inputs remain a later deployment prerequisite; no production operation was performed.

**Next:** start Phase 11 in a new chat using Prompt 11.1; read `PHASE_HANDOFF.md` first.

### Phase 9: Student CSV import (PASS, 2026-11-27)

Prompt 9.1 was run by the owner in another tool; 9.2 code had been committed (`1051932`) without a
report. 9.2 was verified and repaired, and 9.3 and 9.4 were done, in one Claude Code chat.

**Prompts completed (evidence).**

| Prompt | Result | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------ | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 9.1    | READY  | Owner ran the kickoff; Phase 8 PASS re-verified here (re-audit entry below).                                                                                                                                                                                                                                                                                                                                                                                                            |
| 9.2    | Done   | Existing `0008`/`0009` migrations and `packages/core/src/imports/` verified against plan.md §9.11, §14.1.1, §14.1.2. Repaired: every copy of an in-file duplicate is rejected (rows listed); a roll number on the importing campus matches even if another campus reuses it; a `phone` column from a President/VP rejects the whole file (new `assertColumnsAllowed` contract hook) instead of being silently dropped. `imports.test.ts`, `imports.int.test.ts` (AC-IMP-01, AC-IMP-02). |
| 9.3    | Done   | `jobs.ts` (`getImportJob`, `listImportJobRows`, `listRecentImportJobs`, `confirmImportJob`, `sendImportActivationEmails`), `report.ts`, `applyStudentImportRows`, migration `0010`, `lib/import-actions.ts` (`import.dry_run`, `import.apply`, `import.activation_send`), `GET /api/v1/imports/[jobId]/report`, `/admin/students/import`, `/hq/students/import`, `/admin/imports/[jobId]`, `/hq/imports/[jobId]`, matrix rows + `import-probes.ts`, `e2e/students-import.spec.ts`.      |
| 9.4    | PASS   | Audit A1–A13 below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

**Acceptance criteria.**

| ID      | Met | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P9-AC-1 | Yes | `parse.ts`: strict UTF-8 (BOM stripped, CR/CRLF normalised, non-UTF-8 and NUL rejected with guidance), ≤ 2 MB (server action limit raised to 3 MB for multipart overhead; parser enforces 2 MB), ≤ 5,000 rows, in-memory parse. Only `file_sha256`, the summary and per-row parsed cells/plan are stored (`import_job`, `import_job_row`); no file is written anywhere. Missing/unknown/duplicate headers reported; academic columns → whole-file rejection with the Phase 15 message; handle columns → "available after Phase 10" (`imports.test.ts`). |
| P9-AC-2 | Yes | `student-contract.ts` + fixture in `imports.int.test.ts`: other-campus roll rejected, empty = no change, `__CLEAR__` clears (diff `kind: "clear"`), year → batch via `batch_session_year` of the campus and current session, section must exist in that batch, allowed student domain, DB and in-file uniqueness, campus roll pattern, configured tracks.                                                                                                                                                                                               |
| P9-AC-3 | Yes | Dry run writes nothing to `student`/`enrolment` (AC-IMP-01). Preview: counts, filterable rows, diffs, row-level reasons, paging. Confirm within 24 h (else `expired`), re-validates the stored cells against the current DB (any change → `failed`, rows listed), applies in one savepoint (forced failure after row 2 rolls back rows 1–2, job `failed` with reason), audits `import.apply` with counts. Report CSV (BOM, formula escaping). AC-IMP-02 covered.                                                                                        |
| P9-AC-4 | Yes | Checkbox off by default; `sendImportActivationEmails`: Phase 6 token flow (`resendStudentActivationForAdmin`, per-email limit), ≤ 500 per run, 5 runs per admin per hour, per-row outcome (`sent`/`failed`/`rate_limited`) in `import_job_row` and in the report; "Send activation emails" button sends the rest.                                                                                                                                                                                                                                       |
| P9-AC-5 | Yes | Campus admins import only into their grant's campus (`scopeFor("imports")` refuses another campus: 403 + `authz.denied`); HQ chooses the campus. Jobs are campus-scoped: another campus's job id is 404 for the page, confirm, emails and report (matrix test "student CSV import (9.3)").                                                                                                                                                                                                                                                              |
| P9-AC-6 | Yes | CHECKS, DB-CHECKS, E2E and AUTHZ pass (below).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

**Deliverables.**

- Database: `0010_import_row_activation.sql` (expand-only: `import_job_row.activation_outcome`, `activation_attempted_at`, check constraint). Rollback: `ALTER TABLE import_job_row DROP CONSTRAINT import_job_row_activation_outcome_check, DROP COLUMN activation_outcome, DROP COLUMN activation_attempted_at;` (no other object depends on them).
- Core: `imports/{types,parse,pipeline,student-contract,jobs,report,index}.ts`.
- Web: `lib/{import-actions,imports-page,api-import-report}.ts`, `components/imports/{import-forms,import-job-view,import-upload-view}.tsx`, the four pages, the report route, "Import CSV" links on both student lists, `next.config.ts` `serverActions.bodySizeLimit: "3mb"`.
- Authz: 4 page routes + `api.imports.report` in `ROUTE_MANIFEST`; matrix rows for the 3 actions and 5 routes; real probes.
- Tests: `imports.test.ts` (9), `imports.int.test.ts` (10: dry run, scope, apply, rollback, expiry, stale preview, scope 404, report, activation, rate limit), matrix test, `e2e/students-import.spec.ts`.

**Commands and results (final audit run, 2026-11-27).**

| Command                                                                     | Result                                                                        |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| DB-CHECKS (`db:reset:local && db:migrate && db:seed:dev`, then `pnpm test`) | exit 0; migrations `0000`–`0010`; seed ok                                     |
| CHECKS (`format:check && lint && typecheck && test && build`)               | exit 0; `65` files / `775` tests; build ok                                    |
| `pnpm test:authz`                                                           | exit 0; `1` file / `11` tests                                                 |
| `pnpm -F @campus-msot/db exec drizzle-kit check`                            | "Everything's fine"                                                           |
| `pnpm e2e`                                                                  | exit 0; `98` passed, `2` skipped (desktop-only gallery tests in `mobile-390`) |

**A5 trace** (`e2e/students-import.spec.ts`, desktop and 390 px): a campus admin uploads a 60-row DEMO
file with 3 bad rows (outside domain, unmapped year, unknown section) → preview shows 57 new, 3
rejected with reasons, 2 pages, nothing written → confirm with emails → 57 `invited` students with one
active enrolment each, "57 sent" → report CSV has 60 rows → a DEMO student opens the Mailpit link and
activates (lands on `/app`, student `active`).

**A6 denials:** campus J admin: G job page 404, confirm 404, emails 404, report 404, upload naming
campus G 403; students and anonymous denied on every import action and the report (matrix);
academic columns rejected for everyone (Phase 15 message).

**A7/A9/A10 scans:** no file storage paths (only `file_sha256` + parsed rows in the DB); 0 TODOs;
error messages reworded to say what to do (malformed line, unmapped year, ambiguous year map, unknown
section lists the valid ones, roll format shows the pattern, too many rows); academic and handle
columns still rejected with the planned messages; fixtures use DEMO names and `.test`/`.example`
domains only.

**Known defects.** None open.

**Decisions and deviations.**

- Each `import_job_row.parsed` also stores the row's parsed cells (`cells`), so Confirm can re-validate
  against the current DB. These are parsed rows, not the file (plan.md §14.1.1).
- Confirm refuses to apply if the re-validated plan differs from the preview (rather than silently
  applying a different plan); the job is marked `failed` with the rows that changed.
- A President/VP (`campus_admin_student`) may not use the `phone` column (whole-file rejection),
  matching the Phase 8 field ceiling for phone.
- Upload audit `import.dry_run` and `import.activation_send` were added beyond plan.md §14.3's
  `import.apply`; the report download is audited as `export.csv` (`list_key: "imports.report"`).
- Activation emails run inline (≤ 500 per run); Phase 11 moves them to the worker queue.

**Dependencies (G10).** `csv-parse` (added with the 9.2 code): MIT, maintained by the same project as
`csv-stringify` (already used), no install scripts, used only in `packages/core/src/imports/parse.ts`.

**Owner inputs needed before production.** **OQ-03** (roll-number formats per campus and real roster
files) is required before production imports. OQ-01, OQ-02b, OQ-11 carried forward.

**Setup / migration actions.** `pnpm db:migrate` (applies `0010`).

**Next phase.** Phase 10, Onboarding gate and profile editing. Prerequisites: Phase 9 PASS (met).

### Re-audit of Phases 7 and 8 (Claude Code, 2026-11-27)

Phases 7 and 8 were built and audited in another tool (Prompts 7.5 and 8.5 below). Both audits were
re-run here under G1 against commit `1051932` because the recorded results could not be trusted as-is.
**Result: Phase 7 PASS, Phase 8 PASS.** No defects needed repair; no code was changed.

**Commands and results (re-audit run).**

| Command                                                                | Result                                                                                                                                                                                                                                          |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docker compose ps`                                                    | db and mailpit healthy                                                                                                                                                                                                                          |
| DB-CHECKS (`db:reset:local && db:migrate && db:seed:dev`), then CHECKS | exit 0; migrations `0000`–`0009`; prettier, eslint, typecheck clean; `65` files / `766` tests passed; build ok                                                                                                                                  |
| `pnpm test:authz`                                                      | exit 0; `1` file / `10` tests                                                                                                                                                                                                                   |
| `pnpm e2e`                                                             | exit 0; `96` passed, `2` skipped (desktop-only gallery tests in `mobile-390`)                                                                                                                                                                   |
| `pnpm -F @campus-msot/db exec drizzle-kit check`                       | "Everything's fine"                                                                                                                                                                                                                             |
| `audit_log` after E2E (dev DB)                                         | rows for `campus.create`, `session.create`, `batch.create`, `section.create`, `role.assign`, `role.invite_accepted`, `role.revoke`, `settings.update`, `student.{create,update,deactivate,reactivate,resend_activation,transfer}`, `export.csv` |

**What was checked.**

- **A2/A3 code review.** `dal/hq-structure.ts` (archive blockers for active/invited students and active
  grants, slug immutable once any student exists, session-current proposal applied only on confirm);
  `dal/hq-admins.ts` (same-campus active student only, one active grant per user plus DB partial unique
  index, self-change refused, staff domain or audited exception, revoke keeps student, staff disabled
  with sessions and invite links revoked, mail failure rolls back); `hq-*-actions.ts` (Super Admin
  `can()` + 15-minute fresh auth for `role.*` and `settings.*`); `dal/students.ts` and
  `dal/student-management.ts` (SQL-level `campusCondition` scope, `?campusId=` tamper → 403,
  out-of-scope ids → 404, deactivated excluded by default); `exports/*` + `lib/api-exports.ts` (same
  query and Scope without pagination, audience-filtered columns, BOM, IST offsets, formula escaping,
  `export.csv` audit with row count).
- **A5 traces** are exercised end to end by `e2e/hq-campuses.spec.ts` ("DEMO Pune" campus, session,
  batch, section), `e2e/hq-admins.spec.ts` (President assign/revoke, staff invite → Mailpit → accept),
  `e2e/hq-settings.spec.ts` (domains), `e2e/students-{list,crud,export}.spec.ts` (filter, add, edit,
  deactivate, export, HQ transfer between DEMO campuses).
- **A6 denials:** the AUTHZ matrix covers every action key registered in `apps/web/src/lib/*` (31 keys,
  none missing) across all actors; self-revocation, cross-campus President and archive-with-students are
  covered in `hq-admins.int.test.ts` and `hq-structure.int.test.ts`.
- **A7:** every `webAction`/`routeHandler` in the new action files has an `audit` config; 0 TODOs or
  placeholder tabs; zero-student empty state present; `/admin` and `/hq` have `loading.tsx`, the root
  `error.tsx` covers errors.
- **A9/A10:** no privacy field editor, audit viewer, scoring UI, import UI, PDF or later-phase tabs
  (only honest "arrives in Phase N" text). No secrets or real personal data in tracked files; test
  passwords and `.test` / `.example` addresses are synthetic.
- The Phase 4/5 re-audit warning "deactivation flows must call `revokeAllSessionsForUser`" is now met
  (`deactivateStudent`, `revokeAdminGrant`).

**Accepted with warnings (not blocking P7/P8 criteria).**

- `executeCsvExport` loads every matching row before applying the 50,000-row cap. It is correct, but a
  very large campus would be held in memory first. Querying `maxRows + 1` would be cheaper (Phase 23/24).
- **Phase 9 state (resolved):** the unreported 9.2 code was verified and repaired in this chat; see the
  Phase 9 entry above.

### Phase 8: Student records management and CSV export framework (PASS, 2026-11-27)

**Prompts completed (evidence).**

| Prompt | Result | Evidence                                                                                                                                                                                                                                                                                                                |
| ------ | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 8.1    | READY  | Verified Phase 7 PASS baseline (`DB-CHECKS`, `CHECKS`, `AUTHZ`, `drizzle-kit check`, `E2E`) and confirmed DEMO campuses & campus-admin fixtures.                                                                                                                                                                        |
| 8.2    | Done   | `STUDENT_LIST_DEFINITION`, SQL-scoped `listStudents(scope, listQuery)` + `prof01CompletionPercentSql()`, `/admin/students`, `/hq/students` on `DataTable`/`FilterBar`/`FilterDrawer`, `students.int.test.ts`, `authz-matrix.int.test.ts`, `e2e/students-list.spec.ts`.                                                  |
| 8.3    | Done   | `student-management.ts`, 6 audited `webAction`s (`student.{create,update,deactivate,reactivate,resend_activation,transfer}`), `/admin/students/{new,[id]}`, `/hq/students/{new,[id]}` with 2 tabs (`Profile & Roster`, `Activity`), `student-management.int.test.ts`, `student-probes.ts`, `e2e/students-crud.spec.ts`. |
| 8.4    | Done   | `@campus-msot/core/exports` (`csv-stringify` UTF-8 BOM + IST ISO-8601 + formula escaping + `50_000` row cap), `GET /api/v1/exports/[list].csv` via `routeHandler()`, `export.csv` audit, `DataTable` `exportSlot`, `exports.int.test.ts` (AC-EXP-01…03), `e2e/students-export.spec.ts`.                                 |
| 8.5    | PASS   | Audit A1–A13 below: `CHECKS`, `DB-CHECKS`, `AUTHZ`, `E2E`, `drizzle-kit check`, A7/A9/A10 scans all clean.                                                                                                                                                                                                              |

**Acceptance criteria.**

| ID      | Met | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------- | --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P8-AC-1 | Yes | `listStudents()` + `STUDENT_LIST_DEFINITION` + `/admin/students` & `/hq/students` (`students.int.test.ts`, `e2e/students-list.spec.ts`): roll number, name, batch, year, section, PROF-01 `profileCompletion %`, activation status; batch/year/section/track/status/completion filters; server SQL sorting & pagination.                                                                                                                                                                                                                                   |
| P8-AC-2 | Yes | `student-management.ts` + `student-actions.ts` (`student-management.int.test.ts`, `e2e/students-crud.spec.ts`): add (`invited` + active enrolment, normalized rollNo & email, campus rollPattern & allowed student email domain), edit, deactivate/reactivate (reason required, session & user disable, HQ grant revocation), resend activation (rate-limited Phase 6 token reuse), HQ-only `student.transfer` (ends active enrolment first, single active enrolment invariant, revokes old grant with confirmation, all actions audited).                 |
| P8-AC-3 | Yes | `StudentDetailTabs` + `StudentDetailViewShell` (`/admin/students/[id]`, `/hq/students/[id]`): renders strictly `Profile & Roster` and `Activity` tabs; no later-phase tabs exist.                                                                                                                                                                                                                                                                                                                                                                          |
| P8-AC-4 | Yes | `@campus-msot/core/exports` + `/api/v1/exports/[list].csv` (`exports.int.test.ts`, `authz-matrix.int.test.ts`, `e2e/students-export.spec.ts`): registered `students` reusing `STUDENT_LIST_DEFINITION` & `listStudentsUnpaginated`, audience-filtered columns (`presG` omits `phone`/`deactivatedAt`/`deactivationReason`), UTF-8 BOM, IST offsets, AC-EXP-01 (237 unpaginated rows), AC-EXP-02, AC-EXP-03 (`=`, `+`, `-`, `@`, `\t`, `\r` escaped with `'`), and `export.csv` audit with `{ list_key, filters, row_count, columns, contains_sensitive }`. |
| P8-AC-5 | Yes | `students.int.test.ts`, `student-management.int.test.ts`, `authz-matrix.int.test.ts`, `e2e/students-*.spec.ts`: cross-campus list `?campusId=` tamper -> 403 (`authz.denied`), cross-campus detail/mutations -> 404, cross-campus export -> 403, students denied exports (`403`), anon denied (`401`), DS-4 deactivated exclusion & status filter reveal.                                                                                                                                                                                                  |
| P8-AC-6 | Yes | `CHECKS`, `DB-CHECKS`, `E2E` (`96 passed`, `2 skipped`), and `AUTHZ` (`10/10`) all pass.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

**Deliverables.**

- Core (`packages/core`): `list/{define,students,index}.ts` (promoted from web), `dal/students.ts` (`listStudents`, `listStudentsUnpaginated`, `getStudentFilterOptions`), `dal/student-management.ts`, `auth/activation.ts` (`issueAndSendStudentActivation`, `resendStudentActivationForAdmin`), `authz/route-handler.ts` (`RoutePolicyEvalContext` with `request`), `authz/route-manifest.ts` (7 new routes/APIs), `authz/index.ts` (`computeProfileCompletionPercent`), `exports/{csv,define,students,index}.ts` (`@campus-msot/core/exports`).
- Web (`apps/web`): `lib/use-url-list-query.ts`, `lib/students-list.ts`, `lib/student-actions.ts`, `lib/api-exports.ts`, `components/students/{student-list-view,student-create-form,student-detail-forms,student-detail-tabs,student-detail-view}.tsx`, `components/ui/icons.tsx` (`DownloadIcon`), `app/admin/students/{page,new/page,[id]/page}.tsx`, `app/hq/students/{page,new/page,[id]/page}.tsx`, `app/api/v1/exports/[list]/route.ts`, `ADMIN_NAV` & `HQ_NAV` "Students" links live.
- Tests: `packages/core/src/dal/{students,student-management}.int.test.ts`, `packages/core/src/exports/exports.int.test.ts`, `apps/web/test/authz/{authz.matrix,student-probes,authz-matrix.int.test}.ts`, `e2e/{students-list,students-crud,students-export}.spec.ts`.

**Commands and results (final audit run, 2026-11-27).**

| Command                                                                                        | Result                                                                                                                     |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `DB-CHECKS` (`db:reset:local && db:migrate && db:seed:dev && test`)                            | exit `0`; 300 seeded students across 3 campuses                                                                            |
| `CHECKS` (`format:check && lint && typecheck && test && build`)                                | exit `0`; Prettier, ESLint, TypeScript, `63` Vitest files / `754` tests, build ok                                          |
| `pnpm test:authz`                                                                              | exit `0`; `1` file / `10` tests (all Phase 8 actions & CSV export route probed for real across 9 fixtures)                 |
| `pnpm e2e`                                                                                     | exit `0`; `96` passed, `2` skipped (desktop-only gallery tests in `mobile-390`)                                            |
| `pnpm -F @campus-msot/db exec drizzle-kit check`                                               | exit `0` ("Everything's fine")                                                                                             |
| A7 / A9 / A10 scans (TODOs, placeholder tabs, empty states, CSV escaping, imports/PDF/secrets) | clean; 0 TODOs/placeholders, empty states present, no imports/PDF/later-phase tabs, `.test`/`.example` synthetic data only |

**Tests.** Passed `754` Vitest (incl. `10` AUTHZ) and `96` Playwright; `2` skipped by design. Failed: none. Not run: CI on GitHub (not pushed, G13).

**Known defects.** None open.

**Decisions and deviations.**

- Added `RoutePolicyEvalContext` (`request: Request`) on `routeHandler()` so `GET /api/v1/exports/[list].csv` validates dynamic `[list]` pathnames and multi-value filter search params (such as `?status=active&status=invited`) inside policy before `scopeFor` and auditing.
- Student detail pages call Next.js `notFound()` inside `/admin` and `/hq` Suspense boundaries (`loading.tsx`), rendering the `404` `Page not found` UI cleanly for out-of-scope or missing student IDs without exposing foreign-campus data.

**Dependencies added (G10).** `csv-stringify` in `@campus-msot/core`.

**Owner inputs needed before production.** **OQ-01** (production student and staff email domains) and **OQ-02b** / **OQ-11** carried from earlier phases.

**Setup / migration actions.** None (no new DB migrations in Phase 8; run `pnpm install` for `csv-stringify`).

**Next phase.** Phase 9, Student CSV import. Prerequisites: Phase 8 PASS (met).

### Phase 7: HQ structure and admin management (PASS, 2026-11-27)

**Prompts completed (evidence).**

| Prompt | Result | Evidence                                                                                                                                                                                                                 |
| ------ | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 7.1    | READY  | Kickoff verified Phase 6 baseline and Phase 7 plan sections.                                                                                                                                                             |
| 7.2    | Done   | `/hq/campuses` & `/hq/campuses/[slug]`, `HqShell` DB campus selector (`DS-5`), 15 `tenancy` `webAction`s (`campus.*`, `session.*`, `batch.*`, `section.*`), `hq-structure.int.test.ts` (8/8), `e2e/hq-campuses.spec.ts`. |
| 7.3    | Done   | `/hq/admins`, `/staff/accept`, `role.*` & `auth.staff_invite_accept` actions, `hq-admins.int.test.ts` (8/8), `e2e/hq-admins.spec.ts`, `authz-matrix.int.test.ts` (`AC-ROLE-02`, `AC-ROLE-04`, `AC-ROLE-08`).             |
| 7.4    | Done   | `/hq/settings`, migration `0007`, `hq-settings.ts`, `rate-limit-settings.ts`, `hq-settings.int.test.ts`, `e2e/hq-settings.spec.ts`, `authz.test.ts` (`scopeFor` DS-3), `authz-matrix.int.test.ts`.                       |
| 7.5    | PASS   | Audit A1–A13 below: `CHECKS`, `DB-CHECKS`, `AUTHZ`, `E2E`, `drizzle-kit check`, A7/A9/A10 scans all clean.                                                                                                               |

**Acceptance criteria.**

| ID      | Met | Evidence                                                                                                                                                                                                                                                                                                                                          |
| ------- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P7-AC-1 | Yes | `hq-structure.int.test.ts` (8/8) + `e2e/hq-campuses.spec.ts`: campus CRUD, deactivate, archive precondition block, slug immutability, session current proposal/confirm, batch/section CRUD, all audited (`AC-ROLE-03`).                                                                                                                           |
| P7-AC-2 | Yes | `hq-admins.int.test.ts` (8/8) + `e2e/hq-admins.spec.ts`: same-campus student assign (President/VP/Other), staff invite (staff domain or audited exception), Mailpit 7-day hashed token, `/staff/accept`, optional TOTP, 15m re-auth.                                                                                                              |
| P7-AC-3 | Yes | `hq-admins.int.test.ts` + `authz-matrix.int.test.ts` + `e2e/hq-admins.spec.ts`: 1 active campus-admin grant per user (`23505` + rule error), cross-campus student rejected, revoke keeps student (`AC-ROLE-04`), staff disabled + sessions revoked, self-changes blocked (`AC-ROLE-08`), `AC-ROLE-02` scope verified.                             |
| P7-AC-4 | Yes | `hq-settings.int.test.ts` + `e2e/hq-settings.spec.ts` + `authz-matrix.int.test.ts`: student/staff domains (bare or explicit `*.`), `directory.crossCampus`, `leaderboard.studentScope` reflected in `scopeFor`, staleness, rate limits, `security.requireMfaForCampusAdmins`, Zod validation, 15m re-auth, `settings.update` before/after audits. |
| P7-AC-5 | Yes | `apps/web/src/app/hq/layout.tsx` + `HqCampusSelector` + `e2e/hq-campuses.spec.ts`: options come from DB (excluding archived) and filter lists without narrowing `Scope`.                                                                                                                                                                          |
| P7-AC-6 | Yes | `apps/web/test/authz/authz.matrix.ts` + `hq-probes.ts` + `authz-matrix.int.test.ts` (7/7): all 26 new actions executed for real across all 9 actors; CAs and students denied (`403`); `CHECKS`, `DB-CHECKS`, `E2E`, `AUTHZ` pass.                                                                                                                 |

**Deliverables.**

- Database (`packages/db`): migration `0007_allowed_email_domain_wildcard.sql` (expand-only check constraint update on `allowed_email_domain` allowing explicit leading `*.`); `schema.int.test.ts` constraint tests.
- Core (`packages/core`): `dal/hq-structure.ts`, `dal/hq-admins.ts`, `dal/hq-settings.ts`, `auth/staff-invite.ts` (`STAFF_INVITE_POLICY`, 7-day hashed `staff_invite` tokens, `acceptStaffInvite`, `isAllowedStaffEmailDomain`), `auth/rate-limit-settings.ts` (`loadAuthRateLimits`), `settings/store.ts` (`getSettingDetails`), `authz/viewer.ts` (`security.requireMfaForCampusAdmins` enforcement), `mail/templates.ts` (`staff_invite`, `staff_grant_notice`).
- Web (`apps/web`): `/hq/campuses`, `/hq/campuses/[slug]`, `/hq/admins`, `/hq/settings`, `/hq/loading.tsx`, `/staff/accept`, `HqCampusSelector`, `lib/hq-{campus,admin,settings}-actions.ts`, `lib/staff-invite-actions.ts`, `lib/hq-{policy,form,campus-filter}.ts`, `lib/form-schemas.ts`, `nav-config.ts` (`/hq/campuses`, `/hq/admins`, `/hq/settings` live).
- Tests: `hq-structure.int.test.ts`, `hq-admins.int.test.ts`, `hq-settings.int.test.ts`, `authz/hq-probes.ts`, `authz-matrix.int.test.ts`, `e2e/hq-campuses.spec.ts`, `e2e/hq-admins.spec.ts`, `e2e/hq-settings.spec.ts`, `e2e/support/hq.ts`.

**Commands and results (final audit run, 2026-11-27).**

| Command                                                              | Result                                                                            |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `DB-CHECKS` (`db:reset:local && db:migrate && db:seed:dev && test`)  | exit `0`; migrations `0000`–`0007`, seed 3 campuses / 300 students / 2 domains    |
| `CHECKS` (`format:check && lint && typecheck && test && build`)      | exit `0`; Prettier, ESLint, TypeScript, `60` Vitest files / `740` tests, build ok |
| `pnpm test:authz`                                                    | exit `0`; `1` file / `7` tests (all 26 Phase 7 actions probed for real)           |
| `pnpm e2e`                                                           | exit `0`; `84` passed, `2` skipped (desktop-only gallery tests in `mobile-390`)   |
| `pnpm -F @campus-msot/db exec drizzle-kit check`                     | exit `0` ("Everything's fine")                                                    |
| A7 / A9 / A10 scans (TODOs, `audited` flags, deferred scope, `.env`) | clean; 0 TODOs, all 26 new actions `audited: true`, 0 deferred UIs, 0 secrets     |

**Tests.** Passed `740` Vitest (incl. `7` AUTHZ) and `84` Playwright; `2` skipped by design. Failed: none. Not run: CI on GitHub (not pushed, G13).

**Known defects.** None open.

**Decisions and deviations.**

- Fresh re-authentication (`isFreshAuth(..., 15)`) is enforced uniformly across all `settings.*` mutations as well as all `role.*` mutations.
- Staff invite acceptance creates credentials directly via Better Auth's password hasher on a `disabled` user row and flips `status = 'active'` atomically upon single-use token acceptance.
- `e2e/hq-settings.spec.ts` restores touched `system_setting` rows in `finally` so parallel Playwright workers observe defaults.

**Dependencies added (G10).** None.

**Owner inputs needed before production.** **OQ-01** (production student and staff domains for `allowed_email_domain`), **OQ-02b** (official campus display names), and **OQ-11** (title tier confirmation; defaults per `plan.md` §4.5). None blocks Phase 8.

**Setup / migration actions.** Apply migration `0007_allowed_email_domain_wildcard.sql` via `pnpm db:migrate`. Rollback: delete/rewrite any `allowed_email_domain` rows beginning with `*.` and restore the `0001` check constraint without `(\*\.)?`.

**Next phase.** Phase 8, Student records management and CSV export framework. Prerequisites: Phase 7 PASS (met).

### Re-audit of Phases 4 and 5 (Claude Code, 2026-11-27)

Phases 4–6.2 were built in another tool. Both final audits (4.5, 5.6) were re-run here under G1 because
the recorded results could not be trusted as-is. **Result: Phase 4 PASS, Phase 5 PASS** after the
repairs below. Phase 6 was then completed and audited in the same chat (entry above).

**Defects found and repaired.**

| #   | Finding                                                                                                                                                                                                     | Repair                                                                                                                                                                                                             |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | **CHECKS failed** (`pnpm typecheck`): `packages/core/src/auth/activation.ts` called Better Auth's undocumented `internalAdapter.createUser` with the wrong arity (1.7.28 requires a provisioning `source`). | Create the `user` + `credential` account rows with Drizzle inside the caller's transaction and hash via `auth.$context.password.hash` (same pattern as Phase 4 `completeSetPasswordToken`). Optional `auth` input. |
| 2   | Hard-coded fallback secret `dev-test-ephemeral-secret-…` in the same function when `BETTER_AUTH_SECRET` was unset outside production (Phase 4 A7: no default credentials).                                  | Removed; the function no longer builds its own auth instance.                                                                                                                                                      |
| 3   | Phase 5 A6: anonymous member-API calls returned 401 **with a JSON error body**; A6 requires an empty body.                                                                                                  | `routeHandler` returns `new Response(null, { status: 401 })` for `UnauthenticatedError`; `/api/v1/me` likewise. Unit, matrix and E2E assertions now require `""`.                                                  |
| 4   | Phase 5 A5: login without `next` sent every role to `/`, not its zone home.                                                                                                                                 | `zoneHomeForRoles()` in `apps/web/src/lib/routes.ts`: super_admin → `/hq`, campus_admin (incl. President/VP) → `/admin`, otherwise `/app`. Used by `loginAction` and `verifyMfaLoginAction` when `next` is absent. |
| 5   | `nav-config.ts` listed `/hq/audit` as `deliveredBy: "Phase 5"` (it is Phase 21; pre-existing from Phase 3, harmless because planned items never render as links).                                           | Label corrected to Phase 21.                                                                                                                                                                                       |

**Tests changed.** `routes.test.ts` (+1 zone-home test); `wrappers.test.ts`, `authz-matrix.int.test.ts`
(empty 401 body); `e2e/boundaries.spec.ts` (student lands on `/app`, campus admin on `/admin`, empty 401
body); `e2e/auth.spec.ts` (unsafe `next` lands on same-origin `/app`, never `evil.example`; Super Admin
TOTP login without `next` lands on `/hq`; reset test signs in with `next=/about`).

**Commands and results (final re-audit run).**

| Command                                                                               | Result                                                                                               |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `docker compose ps`                                                                   | db and mailpit healthy                                                                               |
| DB-CHECKS + CHECKS (`db:reset:local && db:migrate && db:seed:dev`, then CHECKS)       | exit 0; prettier, eslint, typecheck clean; 55 files / 698 tests passed; build ok                     |
| `pnpm test:authz`                                                                     | exit 0; 3 tests                                                                                      |
| `pnpm e2e` (full, incl. gallery; port 3000 free)                                      | exit 0; 68 passed, 2 skipped (desktop-only gallery tests in `mobile-390`)                            |
| `pnpm -F @campus-msot/db exec drizzle-kit check`                                      | "Everything's fine"                                                                                  |
| A7 scans (TODO/FIXME, log calls with token/password/secret, `@campus-msot/db` in web) | clean; the only match is the bootstrap CLI printing the one-time set-password link (required by 4.4) |
| A9 (`/events`, legacy redirects, practice implementation)                             | none; `/events` exists only as a planned (non-link) nav entry                                        |
| A10 (`.env` ignored, `.env.example` names only, CSP)                                  | ok; `script-src` is nonce + `strict-dynamic`, no `unsafe-inline` (dev adds `unsafe-eval` only)       |

**Accepted with warnings (not blocking P4/P5 criteria).**

- `extractClientIp` trusts `x-real-ip` / `x-forwarded-for` as sent. Behind no proxy, a client can rotate
  them to dodge the per-IP limits (per-email limits still hold). Decide trusted-proxy handling with
  hosting (Phase 24/25).
- Better Auth's `/change-password`, `/list-sessions`, `/revoke-session(s)` endpoints are still enabled.
  Phase 6.4 builds audited, re-auth-gated equivalents and should add these to `DISABLED_AUTH_PATHS`.
- A user disabled after sign-in keeps existing sessions until they expire; deactivation flows (Phases
  7/8) must call `revokeAllSessionsForUser`.
- The matrix runner evaluates zone and Phase 4 action rows via `can()` re-implementations of the
  guards; E2E covers the real guards. Prefer executing the real guard/action in later phases.

### Phase 6: Student activation and session management (PASS, 2026-11-27)

**Prompts completed (evidence).**

| Prompt | Result | Evidence                                                                                                                                                                                                                                        |
| ------ | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 6.1    | READY  | Done in another tool; Phase 5 re-verified PASS (re-audit above).                                                                                                                                                                                |
| 6.2    | Done   | `/activate` + `auth.activation_request`; `activation.int.test.ts`: four eligibility cases with identical responses, exactly one Mailpit email, 5/h email and 20/h IP limits; matrix rows.                                                       |
| 6.3    | Done   | `activation-verify.int.test.ts` 6/6 (success, 5 wrong → burned, expired, reused, existing-account email, race → one user); `e2e/activation.spec.ts` full Mailpit activation (desktop + 390 px).                                                 |
| 6.4    | Done   | `/app/me/settings` + 3 audited actions; 11 user-agent unit tests; AUTHZ tamper test (foreign session id → 404); `e2e/settings.spec.ts` 6/6 (immediate revocation in a second context, sign out everywhere, password change, anonymous → login). |
| 6.5    | PASS   | Audit A1–A13 below.                                                                                                                                                                                                                             |

**Acceptance criteria.**

| ID      | Met | Evidence                                                                                                                                                                                                              |
| ------- | --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P6-AC-1 | Yes | `activation.int.test.ts`: non-allowed domain → generic message, no token, no email, no user.                                                                                                                          |
| P6-AC-2 | Yes | Same file: allowed domain with no roster row → generic message, no token or email.                                                                                                                                    |
| P6-AC-3 | Yes | `activation-verify.int.test.ts` + E2E: correct roll number activates; the 5th wrong attempt burns the token so every later attempt (the 6th, even correct) fails; single-use; 30-minute expiry (`ACTIVATION_POLICY`). |
| P6-AC-4 | Yes | `activation.int.test.ts`: 6th request per email/hour and 21st per IP/hour throw `ActivationRateLimitError`.                                                                                                           |
| P6-AC-5 | Yes | `e2e/settings.spec.ts`: session list, revoke one and sign out everywhere take effect on the other context's next request (DB sessions, no cookie cache).                                                              |
| P6-AC-6 | Yes | `rg -n "msot-hiet\|@[a-z0-9-]+\.(org\|com\|in)" apps packages`: only reserved `example.com` URL-credential test cases; dev domain `students.mirai.test` comes from the DB allowlist.                                  |
| P6-AC-7 | Yes | DB-CHECKS, CHECKS, E2E and AUTHZ exit 0 (below); matrix rows for `route.app.settings`, `auth.session_revoke`, `auth.sessions_revoke_all`, `auth.password_change`.                                                     |

**Deliverables.**

- Core: `auth/activation.ts` (request + verify; user and credential via Better Auth `auth.api.signUpEmail` on a server-only provisioning instance), `auth/instance.ts` (`serverProvisioning`, `freshAge: 0`), `auth/sessions.ts` (`listOwnSessions`, `revokeOwnSession`), `auth/user-agent.ts` (`summarizeUserAgent`), `auth/policy.ts` (session/password HTTP routes disabled), `dal/getOwnMemberContext`.
- Web: `/activate`, `/activate/verify`, `/login?activated=1` notice, `lib/activation-actions.ts`, `lib/settings-actions.ts`, `/app/me/settings`, `/app` member home, member account controls "Settings" link, member nav Overview live.
- Tests: `activation.int.test.ts`, `activation-verify.int.test.ts`, `user-agent.test.ts`, AUTHZ runner session tamper test, `e2e/activation.spec.ts`, `e2e/settings.spec.ts`.

**Commands and results (final audit run, 2026-11-27).**

| Command                    | Result                                                                                                                 |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| DB-CHECKS + CHECKS         | exit 0; 57 files / 716 tests passed; build ok                                                                          |
| `pnpm test:authz`          | exit 0; 4 tests                                                                                                        |
| `pnpm e2e` (full)          | exit 0; 76 passed, 2 skipped (desktop-only gallery tests in `mobile-390`)                                              |
| `drizzle-kit check`        | "Everything's fine" (no migrations in Phase 6)                                                                         |
| A7 domain scan / TODO scan | no production domain; no TODOs in activation or settings code                                                          |
| A9                         | no onboarding, staff-invite or domain-management UI (only the Phase 5 profile-gate exemption and a Phase 10 comment)   |
| A10                        | no secrets; no real email addresses in tests or seeds (one `@gmail.com` test address replaced with `@outside.example`) |

**Tests.** Passed 716 Vitest (incl. 4 AUTHZ) and 76 Playwright; 2 skipped by design. Failed: none. Not run: CI on GitHub (not pushed, G13).

**Known defects.** None open.

**Decisions and deviations.**

- Better Auth 1.7.28 has no documented server API for creating users while `disableSignUp` is on, so activation uses a separate server-only instance with sign-up enabled and `autoSignIn: false`, bound to the transaction and never mounted. The public handler still rejects sign-up (P4-AC-1 test unchanged). Because Better Auth answers a duplicate email with a synthetic user, an existing account with the roster email is refused and the created row is re-checked.
- Session creation after activation uses `signInEmail` once the transaction commits; on failure the user is sent to `/login?activated=1`.
- Change password requires sign-in or `/reauth` within 15 minutes plus the current password (rate-limited by the re-auth limiter). Better Auth's own `freshAge` check is off because it ignores `/reauth`.
- Settings is reached from the member account controls and the home card; the bottom bar keeps plan.md §15.2's five tabs.
- Phase 10 must change the post-activation redirect (`activation-actions.ts`) and the profile-gate redirect (`zone-guards.ts`) to `/app/onboarding`.

**Dependencies added (G10).** None.

**Owner inputs needed before production.** **OQ-01** (real student email domains for `allowed_email_domain`) and **OQ-02** (activation policy confirmation). Not needed for Phase 7.

**Setup actions.** None beyond earlier phases (no migrations or seed changes).

**Next phase.** Phase 7, HQ structure and admin management. Prerequisites: Phase 6 PASS (met).

### Phase 5: Authorization core and route boundaries (PASS, 2026-11-27)

**Prompts completed (evidence).**

| Prompt | Result | Evidence                                                                                                                                                                                                                             |
| ------ | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 5.1    | READY  | Verified working tree (`HEAD 63ff85a`), Phase 4 DB-CHECKS/CHECKS/E2E baseline, and Next.js 16 docs (`proxy.ts`, headers, CSP nonces, route groups).                                                                                  |
| 5.2    | Done   | Implemented `@campus-msot/core/authz` (`getViewer`, `can`, branded `scopeFor`, `FIELD_REGISTRY` + `project()`, typed errors 401/403/404/409/422) plus unit (`@ts-expect-error` Scope brand check) and integration tests.             |
| 5.3    | Done   | Implemented `action()`, `routeHandler()`, `apps/web/src/lib/action.ts`, `@campus-msot/core/dal`, ESLint `no-restricted-imports` + `dal-boundary.test.ts` (proven on deliberate violation), `safeHttpsUrl`, and `authz.denied` audit. |
| 5.4    | Done   | Implemented `apps/web/src/proxy.ts` (CSP nonces, security/noindex headers, redirects), zone guards (`/app`, `/admin`, `/hq`), public pages, `robots.txt`/`sitemap.xml`, `/practice` placeholder + 307 redirects, and ADR-0006.       |
| 5.5    | Done   | Built 9-actor DB fixtures (`seedAuthzFixtures`), `tamper()` helpers, `ROUTE_MANIFEST`, `authz.matrix.ts`, and `pnpm test:authz` runner (proven to fail on missing matrix row `auth.reauth`).                                         |
| 5.6    | PASS   | Audit A1–A13 below: diff/TODO/DAL/CSP/secret scans clean, no deferred Interview Practice / `/events` / legacy redirect leakage, `CHECKS` / `AUTHZ` / `E2E` (excluding dev-locked gallery spec; noted below) green.                   |

**Acceptance criteria.**

| ID      | Met | Evidence                                                                                                                                                                                                                                                               |
| ------- | --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P5-AC-1 | Yes | `packages/core/src/authz/` implements `getViewer`, `can`, branded `Scope` (`scopeFor`), `FIELD_REGISTRY`, and `project`; `authz.test.ts` includes `@ts-expect-error` non-constructible `Scope` assertions.                                                             |
| P5-AC-2 | Yes | `packages/core/src/dal/index.ts` enforces `Scope`; root `eslint.config.js` (`no-restricted-imports`) and `apps/web/src/lib/dal-boundary.test.ts` forbid `@campus-msot/db` in `apps/web` (verified on deliberate probe).                                                |
| P5-AC-3 | Yes | `proxy.ts` redirects unauthenticated `/app`, `/admin`, `/hq` -> `/login?next=...` with `X-Robots-Tag: noindex, nofollow` & `Cache-Control: private, no-store`; `/api/v1/me` returns 401 with zero member data (`e2e/boundaries.spec.ts` + `authz-matrix.int.test.ts`). |
| P5-AC-4 | Yes | Public routes (`/`, `/campuses/[slug]`, `/practice`, `/about`, `/help`, `/privacy`, `/terms`) render anonymously; `/practice` has no interactive controls; reserved practice paths 307 -> `/practice`; draft pages show OQ-24 banner; ADR-0006 written.                |
| P5-AC-5 | Yes | `zone-guards.ts` & `e2e/boundaries.spec.ts`: student denied `/admin` & `/hq`; CA denied `/hq`; Super Admin without TOTP held at `/mfa/setup`.                                                                                                                          |
| P5-AC-6 | Yes | `proxy.ts` emits per-request nonce `script-src` (zero `unsafe-inline` for scripts), HSTS (prod), `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `frame-ancestors 'none'`; `routes.test.ts` verifies `next=` sanitization.                                         |
| P5-AC-7 | Yes | `pnpm test:authz` (`apps/web/test/authz/authz-matrix.int.test.ts`) validates 100% coverage of `ACTION_REGISTRY` + `ROUTE_MANIFEST` against `authz.matrix.ts` (proven to fail on deliberate missing row) and executes all rows.                                         |
| P5-AC-8 | Yes | `CHECKS`, `AUTHZ` (`pnpm test:authz`), and Playwright `E2E` (`boundaries`, `auth`, `smoke`, `theme`, `prod-only`) exited 0 in the final audit.                                                                                                                         |

**Deliverables.**

- Authorization core (`@campus-msot/core/authz`): `errors.ts`, `types.ts`, `fields.ts` (`FIELD_REGISTRY`, `allowedKeysFor`, `project`), `viewer.ts` (`getViewer`, `ANONYMOUS_VIEWER`, `computeProfileComplete`), `scope.ts` (branded `Scope`, `scopeFor`, DS-1/DS-3 settings), `policies.ts` (`ACTION_POLICIES`, `can` in §4.4 9-layer order), `action.ts` (`action`, `ACTION_REGISTRY`, `registerAction`), `route-handler.ts` (`routeHandler` with CSRF same-origin + JSON checks), `audit-denied.ts` (`recordAuthzDenied`), `route-manifest.ts` (`ROUTE_MANIFEST`), `tamper.ts`, and `testing.ts` / `matrix-fixtures.ts` (`@campus-msot/core/authz/testing`).
- DAL & validation (`@campus-msot/core/dal`, `@campus-msot/core/validation`): `Scope`-gated `listStudents`, `countStudents`, `getStudentById`, `listBatches`, `listSections`, `getPublicCampusBySlug`, `listActivePublicCampuses`; `safeHttpsUrl` (tracking param strip, no credentials, `<= 2048` chars, zero upload deps).
- Boundary & web layer (`apps/web`): `src/proxy.ts`, `src/lib/{routes,zone-guards,action,api-me}.ts`, `src/lib/auth-actions.ts` action registrations, zone layouts/pages (`app/`, `admin/`, `hq/`), `(public)/` pages (`/` Home, `/campuses/[slug]`, `/practice`, `/about`, `/help`, `/privacy`, `/terms`), `/api/v1/me`, `robots.ts`, `sitemap.ts`, `docs/adr/0006-interview-practice-boundary.md`.
- Matrix & harness (`apps/web/test/authz/`): `authz.matrix.ts`, `authz-matrix.int.test.ts`, plus root script `pnpm test:authz`.

**Commands and results (final audit run, 2026-11-27).**

| Command                                                                                                                                             | Result                                                                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `CHECKS` (`format:check && lint && typecheck && test && build`)                                                                                     | exit 0; 53 Vitest files / 686 tests passed; ESLint DAL boundary + Prettier + TypeScript + Next build ok                                   |
| `pnpm test:authz`                                                                                                                                   | exit 0 (`1` file / `3` tests covering `ACTION_REGISTRY`, `ROUTE_MANIFEST`, 9 DB fixtures, `tamper()`, DS-1 audit, `forbiddenKeys`)        |
| `E2E` (`E2E_PORT=3000 pnpm exec playwright test e2e/boundaries.spec.ts e2e/auth.spec.ts e2e/smoke.spec.ts e2e/theme.spec.ts e2e/prod-only.spec.ts`) | exit 0 (`42 passed` across desktop, mobile-390, and production); `e2e/gallery.spec.ts` unrun while external PID `18747` holds port `3000` |
| `pnpm -F @campus-msot/db exec drizzle-kit check`                                                                                                    | exit 0 (no schema drift)                                                                                                                  |
| A7 / A9 / A10 scans (TODOs, `@campus-msot/db` in web, CSP `script-src`, secret scan)                                                                | clean; zero TODOs in guards, zero direct DB imports in `apps/web`, zero secrets, zero deferred practice/events/legacy-redirect code       |

**Tests.** Passed 686 Vitest (incl. 3 `pnpm test:authz` matrix integration tests) and 42 Playwright (`boundaries`, `auth`, `smoke`, `theme`, `prod-only`). Failed: none. Not run: `e2e/gallery.spec.ts` (dev-only server blocked by pre-existing PID `18747` on port `3000`).

**Known defects.** None open. Running full `pnpm e2e` (including `e2e/gallery.spec.ts`) requires stopping the external dev server on port `3000` first.

**Decisions and deviations.**

- Member API routes (`routeHandler`) return `401` `{ error: { code: "UNAUTHENTICATED", message: "Authentication is required." } }` with zero member data and `noindex, nofollow` / `private, no-store` headers; Phase 4 auth actions are registered in `ACTION_REGISTRY` via `apps/web/src/lib/auth-actions.ts`.
- Deferred `editor` (`content_editor`) fixture in `authz.matrix.ts` / `seedAuthzFixtures` until the Interview Practice CMS arrives (`DS-6`, `prompts.md §12`).
- Extracted `handleGetMe` into `apps/web/src/lib/api-me.ts` so Next.js App Router `route.ts` exports only `GET` while tests can inject rollback DB transactions.

**Owner inputs needed.** None for Phase 6. Draft legal/info copy review (OQ-24) and production email domain allowlist (D-5) remain deferred.

**Next phase.** Phase 6, Student activation and session management. Prerequisites: Phase 5 PASS (met).

### Phase 4: Authentication core (PASS, 2026-11-27)

**Prompts completed (evidence).**

| Prompt | Result | Evidence                                                                                                                                                                                                                          |
| ------ | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 4.1    | READY  | Verified git state, Phase 2 & 3 DB-CHECKS/CHECKS/E2E baseline, and Better Auth 1.7.28 APIs/types.                                                                                                                                 |
| 4.2    | Done   | Mounted Better Auth 1.7.28 at `/api/auth/[...all]`, disabled public sign-up (`disableSignUp`), applied migrations `0003` & `0004`, configured cookie flags & DB sessions, tested constraints & `enforceAdminSessionLimits`.       |
| 4.3    | Done   | Built `@campus-msot/core/{mail,ratelimit}`, safe `next` sanitizer (`@campus-msot/core/url`), `/login`, `/forgot-password`, `/reset-password`, logout, and Mailpit E2E reset + multi-session revocation; flipped `PUBLIC_SIGN_IN`. |
| 4.4    | Done   | Built `@campus-msot/core/audit`, `pnpm bootstrap:super-admin`, `/set-password`, `/mfa/setup`, `/mfa/verify`, `/reauth`, `requireMfaSatisfied`, `requireFreshAuth(15)`, migration `0006`, CLI integration + full MFA E2E.          |
| 4.5    | PASS   | Audit A1–A13 below: diff/scans clean, `drizzle-kit check` clean, `.env` secret hygiene verified, DB-CHECKS, CHECKS and E2E passed after handoff updates.                                                                          |

**Acceptance criteria.**

| ID      | Met | Evidence                                                                                                                                                                                             |
| ------- | --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P4-AC-1 | Yes | Handler mounted at `apps/web/src/app/api/auth/[...all]/route.ts`; `auth.int.test.ts` proves `/sign-up/email` and `signUpEmail` return `EMAIL_PASSWORD_SIGN_UP_DISABLED` and create 0 users.          |
| P4-AC-2 | Yes | `e2e/auth.spec.ts` exercises wrong password, unknown email (identical generic `"Invalid email or password"`), valid sign-in with safe `next`, and logout clearing session cookie & DB session.       |
| P4-AC-3 | Yes | `instance.test.ts` + `auth.int.test.ts` + E2E verify `HttpOnly`, `SameSite=Lax`, production `Secure` & `__Secure-` prefix, 7-day rolling DB sessions; `session-limits.test.ts` tests 12 h / 2 h.     |
| P4-AC-4 | Yes | `reset-and-limits.int.test.ts` + `e2e/auth.spec.ts`: 30-min hashed single-use token, generic response, revokes all sessions, sends reset + confirmation emails via Mailpit API.                      |
| P4-AC-5 | Yes | `ratelimit.test.ts`, `ratelimit.int.test.ts`, and `reset-and-limits.int.test.ts`: DB fixed-window limits enforced (`5/15m` email, `30/15m` IP on login; `3/1h` email on reset; `10/15m` reauth).     |
| P4-AC-6 | Yes | `bootstrap.int.test.ts` & `e2e/auth.spec.ts`: CLI creates grant + `role.assign` audit (`system:bootstrap`), refuses duplicates, single-use set-password, forced `/mfa/setup`, TOTP login, `/reauth`. |
| P4-AC-7 | Yes | Final audit DB-CHECKS, CHECKS, and Playwright `pnpm e2e` all exited 0 after final edits.                                                                                                             |

**Deliverables.**

- Database (`packages/db`): schema & migrations `0003_identity_and_auth.sql`, `0004_identity_triggers_and_grants.sql` (`REVOKE DELETE, TRUNCATE ON role_assignment FROM campus_app` + `updated_at` triggers), `0005_rate_limit_bucket.sql`, `0006_session_reauth_at.sql`; added `user`, `session` (`last_active_at`, `reauth_at`), `account`, `verification`, `two_factor`, `role_assignment` (CHECK + partial unique indexes), `activation_token`, nullable unique `student.user_id`, `system_setting.updated_by` FK, and `rate_limit_bucket`. Migration helpers separated into `@campus-msot/db/migrate`.
- Core auth (`@campus-msot/core/auth`): Better Auth 1.7.28 Drizzle instance, policy constants, DB session & cookie helpers, `enforceAdminSessionLimits`, `revokeSession` / `revokeAllSessionsForUser`, `touchSessionActivity`, `bootstrapSuperAdmin` + set-password token lifecycle, `requireMfaSatisfied` / `isMfaSatisfied` / `getActiveGrantsForUser` / `recordMfaEnrolled`, `requireFreshAuth` / `isFreshAuth` / `recordSessionReauth` / `consumeReauthAttempt`.
- Core mail, rate limiting, audit & URL (`@campus-msot/core/{mail,ratelimit,audit,url}`): Nodemailer SMTP transport from `SMTP_*` & `MAIL_FROM` + plain-text/HTML templates + token-safe structured logging; Postgres atomic `ON CONFLICT` fixed-window `consume()`; insert-only `writeAudit()` with redaction; `sanitizeNextPath()`.
- CLI (`pnpm bootstrap:super-admin`): `packages/core/scripts/bootstrap-super-admin.ts`.
- Web app (`apps/web`): `/api/auth/[...all]` route, `src/lib/{auth,auth-actions}.ts`, `(public)` layout enforcing Super Admin MFA lock via `PublicShellLayout`, `dev/layout.tsx` MFA lock, routes `/login`, `/forgot-password`, `/reset-password`, `/set-password`, `/mfa/setup` (offline inline-SVG QR + backup codes), `/mfa/verify` (TOTP + backup code), `/reauth` (password or TOTP); flipped `PUBLIC_SIGN_IN` to `"live"` and updated `/`.

**Commands and results (final audit run, 2026-11-27).**

| Command                                                                                 | Result                                                                                                                            |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `docker compose ps`                                                                     | `db` and `mailpit` healthy                                                                                                        |
| DB-CHECKS (`db:reset:local && db:migrate && db:seed:dev && test`)                       | exit 0                                                                                                                            |
| `pnpm -F @campus-msot/db exec drizzle-kit check`                                        | exit 0 (no schema drift)                                                                                                          |
| CHECKS (`format:check && lint && typecheck && test && build`)                           | exit 0; 44 Vitest files / 643 tests passed (525 unit+dom across 33 files, 118 integration across 11 files); web + worker build ok |
| `pnpm e2e`                                                                              | exit 0; 60 passed, 2 skipped (desktop-only gallery tests in mobile project)                                                       |
| A7 / A9 / A10 scans (TODOs, log calls, `token\|password`, scope leakage, `.env` ignore) | clean; zero tokens/passwords logged, zero default credentials, no Phase 5–7 leakage                                               |
| `pnpm audit --prod`                                                                     | 1 pre-existing moderate dev-tooling advisory (`esbuild <=0.24.2` via `better-auth > drizzle-kit > @esbuild-kit/*`)                |

**Tests.** Passed 643 Vitest (unit+dom 525, integration 118) and 60 Playwright; 2 skipped (desktop-only gallery cases in `mobile-390`). Failed: none. Not run: CI on GitHub (not pushed, G13).

**Known defects.** None open. `pnpm audit --prod` still flags transitive `esbuild <=0.24.2` via `better-auth > drizzle-kit > @esbuild-kit/*`.

**Decisions and deviations.**

- Password hashing uses Better Auth default **scrypt** (`PASSWORD_POLICY` 10–128 chars).
- Better Auth 1.7.28 stores `session.token` plaintext as its lookup key and HMAC-signs cookies using `BETTER_AUTH_SECRET` (table rows alone cannot forge cookies; 1.7.28 has no hashed-session-token storage option). Reset verification identifiers use `verification.storeIdentifier: "hashed"`; set-password links store SHA-256 hex digests in `activation_token.token_hash`.
- Rate limiting uses Postgres table `rate_limit_bucket` (`@campus-msot/core/ratelimit`) wired into Better Auth `hooks.before` and `reauthAction` instead of Better Auth's built-in limiter so limits share one store across API routes, Server Actions, and multiple instances.
- TOTP QR codes on `/mfa/setup` render directly as inline SVG paths from `qrcode` (`QRCode.create`) with zero external network calls or `data:` image URLs.
- Migration helpers (`@campus-msot/db/migrate`) are excluded from `@campus-msot/db`'s browser/server entry so Next.js Turbopack builds do not attempt to bundle the `migrations/` folder.
- `bootstrap:super-admin` lives at `packages/core/scripts/bootstrap-super-admin.ts` rather than a root `scripts/` folder.

**Dependencies added (G10).** Runtime: `better-auth@1.7.28` (MIT), `nodemailer@10.6.1` (MIT-0) in `@campus-msot/core`; `qrcode@^1.5.4` (MIT) in `web`. Dev: `@types/qrcode@^1.5.6` (MIT) in `web`.

**Owner inputs needed.** None for Phase 5. Production `SMTP_*` / `MAIL_FROM` (OQ-22) and non-`.test` allowed student domain (D-5) remain Phase 6 / Phase 25 owner inputs.

**Setup actions.** Run `pnpm db:migrate`; populate `.env` with a generated `BETTER_AUTH_SECRET` (≥ 32 chars) and `SMTP_*` / `MAIL_FROM` (`.env.example` contains variable names only). Bootstrap first Super Admin on a shell via `pnpm bootstrap:super-admin --email <email>`.

**Next phase.** Phase 5, Authorization core and route boundaries. Prerequisites: Phase 4 PASS (met).

### Phase 3: Frontend foundation (PASS, 2026-11-27)

**Owner decision.** OQ-26 (brand assets) not required: the legacy indigo (`#4f46e5`, dark `#6366f1`) is
the placeholder brand (recorded at Prompt 3.1).

**Prompts completed (evidence).**

| Prompt | Result | Evidence                                                                                                                                                                           |
| ------ | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3.1    | READY  | git matched handoff (83 D, 2 M, HEAD `9b79ad9`); DB-CHECKS exit 0 with DEMO banner; CHECKS exit 0 (165 tests); `pnpm e2e` 4/4; schema constraint tests 40/40.                      |
| 3.2    | Done   | Contrast test passes for every listed pair in both themes; no-flash Playwright spec passes against dev and `next start`; CHECKS exit 0 (351 tests).                                |
| 3.3    | Done   | 76 component tests (keyboard paths, 14 axe assertions) + 37 node tests incl. 23 SafeExternalLink/URL rejection cases; CHECKS exit 0 (464 tests).                                   |
| 3.4    | Done   | ListQuery round-trip and strict/lenient tests (28); DataTable, shells, filters tests; E2E axe 0 serious/critical, 20 screenshots, `/dev/*` 404 in production; CHECKS exit 0 (518). |
| 3.5    | PASS   | Audit A1–A13 below.                                                                                                                                                                |

**Acceptance criteria.**

| ID      | Met | Evidence                                                                                                                                                                             |
| ------- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P3-AC-1 | Yes | `apps/web/src/app/tokens.test.ts`: semantic, readiness and data-state tokens (fg/bg/border) in both themes; text ≥ 4.5:1, borders/focus ring ≥ 3:1 (166 pair checks).                |
| P3-AC-2 | Yes | Every 3.3 component has tests in `components/ui/*.test.tsx`, including dialog trap/restore, tabs, menus, radios, checkbox, tooltip, toast.                                           |
| P3-AC-3 | Yes | `data-table.test.tsx` (server pagination, sort with aria-sort, column visibility, card mode); `packages/core/src/list/list.test.ts` (URL round-trip).                                |
| P3-AC-4 | Yes | Shells render only in `/dev/shells/*`; `e2e/prod-only.spec.ts`: `/dev`, `/dev/components`, `/dev/shells`, `/dev/shells/member` → 404; `/app`, `/admin`, `/hq` → 404 without a shell. |
| P3-AC-5 | Yes | `e2e/gallery.spec.ts`: axe (WCAG 2.0–2.2 A/AA tags) 0 serious/critical on 5 pages × light/dark × desktop/390; screenshots 390/768/1024/1440 in `test-results/gallery/`.              |
| P3-AC-6 | Yes | CHECKS exit 0; `pnpm e2e` exit 0 (final run below).                                                                                                                                  |

**Deliverables.**

- Tokens (`apps/web/src/app/globals.css`): legacy tokens unchanged; brand roles (`primary-solid`,
  `on-primary`, `accent-text`), surfaces/elevation, `border-strong`, `focus-ring`; `success`, `warning`,
  `danger` (+`danger-solid`), `info`, `neutral`; readiness `ready`/`almost`/`needs-work`; data states
  `state-ok/stale/failed/pending/not-linked` (aliases). All mapped via `@theme inline`. Type scale
  12–36 only; radius `control` 6 px / `card` 10 px; tabular numerals; global `:focus-visible` ring.
- Theme: Geist via `next/font/google` (self-hosted); `THEME_SCRIPT` in `<head>`, `ThemeSync`,
  `ThemeToggle` (`lib/theme.ts`).
- Components (`apps/web/src/components/ui`): Button, FormField/Input/Textarea/Select/Checkbox/RadioGroup,
  FormStatusMessage/SubmitButton (+ `lib/form-state.ts`), Modal/Drawer/DialogClose, ConfirmDialog,
  DropdownMenu (+CheckboxItem), Tabs, Tooltip, Toaster/useToast, StatusChip, DataStateBadge, StatTile,
  EmptyState, ErrorState, PermissionDenied, Skeleton/SkeletonText/LoadingRegion, SafeExternalLink,
  ThemeToggle, DataTable, Pagination, FilterBar/FilterDrawer/AppliedFilterChips, icons.
- Shells (`apps/web/src/components/shells`): PublicShell, MemberShell, AdminShell, HqShell, `nav-config.ts`.
- Core: `@campus-msot/core/list` (ListQuery), `@campus-msot/core/url` (safe external URL).
- App: `error.tsx`, `global-error.tsx`, `not-found.tsx`; `/dev` gallery (`components`, `shells/[shell]`)
  with a guarded demo server action; `lib/dev-routes.ts`, `lib/use-url-list-query.ts`, `lib/format-time.ts`.
- Tests/tooling: Vitest `dom` project (jsdom, `apps/web/test/setup-dom.ts`, `apps/web/test/axe.ts`);
  Playwright dev + production servers, `production` project, `e2e/global-setup.ts` warm-up.

**Commands and results (final audit run, 2026-11-27).**

| Command                                                                                  | Result                                                                                                           |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `docker compose ps`                                                                      | db and mailpit healthy                                                                                           |
| CHECKS                                                                                   | exit 0; prettier clean, eslint clean, typecheck ok, 32 files / 518 tests, build ok (`/dev/*` prerendered as 404) |
| `pnpm e2e`                                                                               | exit 0; 50 passed, 2 skipped (desktop-only tests in the mobile project): 12 production, 20 axe scans             |
| A7 scans (TODO/placeholder/mock outside `/dev`, unlabelled controls, colour-only status) | none found                                                                                                       |
| A10 secret scan                                                                          | none                                                                                                             |
| `pnpm audit --prod`                                                                      | no known vulnerabilities                                                                                         |

**Tests.** Passed 518 Vitest (unit + DOM 453, integration 65) and 50 Playwright. Failed: none. Not run:
CI on GitHub (not pushed, G13). Note: Phase 2 listed "integration 66"; its own breakdown sums to 65 and
the integration files are unchanged, so the totals are consistent (165 = 100 unit + 65 integration).

**Known defects.** None open. `pnpm audit` (dev) reports one moderate advisory, esbuild ≤ 0.24.2 via
`drizzle-kit` → `@esbuild-kit` (Phase 2 dependency, dev only).

**Decisions and deviations.**

- Legacy dark `--primary` `#6366f1` is 4.47:1 with white text, so solid fills use `--primary-solid`
  (`#4f46e5` in both themes) and dark accent text uses `#818cf8`. Legacy values are unchanged.
- Tailwind's font-size scale is replaced by the plan's 12/14/16/20/24/30/36 (no `text-lg`, `text-5xl`).
- No root `loading.tsx`: it made dynamic routes stream with status 200 before `notFound()` (caught by
  the production 404 test). Zones add segment `loading.tsx` files built from LoadingRegion + Skeleton.
- Native `<select>` for Select; ConfirmDialog is Radix Dialog with `role="alertdialog"`.
- TanStack Table v9 is internal to DataTable; callers pass `DataTableColumn` (id = sort key).
- Planned nav entries are never links; they render only in the gallery as "(planned)" text.
- Absolute times render in `Asia/Kolkata` with "IST"; relative times take a `now` prop for SSR parity.
- `pnpm e2e` now builds the web app locally before starting the production server (~20 s extra).
- No icon library: 23 inline SVG icons.

**Dependencies added (G10).** Runtime: Radix dialog/dropdown-menu/tabs/toast/tooltip/visually-hidden,
clsx, tailwind-merge, @tanstack/react-table 9.3.1 (all MIT); zod in web (already in workspace). Dev:
@testing-library/react/dom/user-event/jest-dom, jsdom (MIT), axe-core and @axe-core/playwright
(MPL-2.0, test-only); vitest/jsdom also declared in web so jest-dom augments the same Vitest copy.

**Owner inputs needed.** None for Phase 4 beyond plan items (OQ-22 email provider when Phase 4 needs it).

**Setup actions.** `pnpm install`; set `ENABLE_DEV_ROUTES=true` in `.env` to browse the gallery locally.
No migrations or seeds changed.

**Next phase.** Phase 4, Authentication core. Prerequisites: Phase 3 PASS (met).

### Phase 2: Data architecture core (PASS, 2026-11-27)

**Prompts completed (evidence).**

| Prompt | Result | Evidence                                                                                                                                                                                                                |
| ------ | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2.1    | READY  | Git state matched the handoff (83 D, HEAD `9b79ad9`); Phase 1 re-verified: compose healthy, CHECKS exit 0 (30 tests), `pnpm e2e` 4/4, `/api/health` 200 no-store, env tests 9/9.                                        |
| 2.2    | Done   | Roles + DBs created (init script idempotent, fresh-volume run verified); reset → migrate on dev and test exit 0; CLI guard refused remote host, wrong DB name, `?host=` override; DDL by `campus_app` denied (7 cases). |
| 2.3    | Done   | 14 tables via migrations 0001 (generated) + 0002 (triggers, grants); 40 constraint/trigger tests pass on freshly reset DBs; `drizzle-kit generate` reports no drift; `drizzle-kit check` ok.                            |
| 2.4    | Done   | `seed:dev` twice → identical counts (300 students …); prod-bootstrap on fresh `_test` DB → 9 settings, 0 students/domains/campuses, rerun inserts 0; scoped helpers refuse without `campusIds`.                         |
| 2.5    | PASS   | Audit A1–A13 below; README fresh-setup trace on a new volume passed (migrate, seed, 165/165 tests).                                                                                                                     |

**Deliverables.**

- DB roles `campus_owner` (owns `campus_msot_dev` / `campus_msot_test`, runs migrations) and `campus_app`
  (CONNECT + DML via default privileges, no DDL, audit_log INSERT/SELECT only):
  `infra/docker/postgres/init/01-campus-roles-and-databases.sql` (pure psql, `\getenv` passwords,
  idempotent). Compose passes `CAMPUS_OWNER_PASSWORD` / `CAMPUS_APP_PASSWORD` (dev defaults);
  `POSTGRES_DB` is now `postgres`. CI runs the same script in its service container.
- `packages/db`: Drizzle 0.45 schema (`src/schema/*`), pools (`createPool`, `createDb`, `getDb`,
  `closeDb`), `runMigrations`, guarded `resetLocalDatabase`, URL guard (`assertLocalDisposableDatabase`),
  `newId()` (UUID v7), `withTransaction`, campus-scoped helpers (`listCampusStudents`,
  `countCampusStudents`, `getCampusStudent`, `listCampusBatches`, `listCampusSections`,
  `campusCondition`, `assertCampusScope`), seeds (`seed/`), CLI helpers (`scripts/target.ts`, export
  `./cli`), integration harness (`test/`, export `./test-harness`).
- Migrations: `0000_extensions_and_privileges` (citext, pg_trgm, schema USAGE, default DML grants),
  `0001_core_schema` (generated), `0002_core_triggers_and_grants` (updated_at triggers, enrolment
  scope triggers, audit_log REVOKE).
- `packages/core/settings`: typed registry (9 keys, Zod schema + default each), `getSetting`,
  `setSetting`, `bootstrapSettings`; CLI `packages/core/scripts/seed-prod-bootstrap.ts`.
- Root scripts `db:generate`, `db:migrate`, `db:reset:local`, `db:seed:dev`, `db:seed:prod-bootstrap`
  (each takes `--test`). Vitest `integration` project (global setup migrates once; `withRollback` per
  test). Env: new `TEST_DATABASE_URL_MIGRATOR`; `.env.example`, README, CLAUDE.md, ADR-0002 updated.

**Commands and results (final audit run, 2026-11-27).**

| Command                                                                       | Result                                                                   |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `docker compose up -d`                                                        | exit 0; db and mailpit healthy (db on 127.0.0.1:5433 locally)            |
| DB-CHECKS (`db:reset:local && db:migrate && db:seed:dev`, then `pnpm test`)   | exit 0; 11 files, 165 tests passed                                       |
| `db:reset:local --test && db:migrate --test && db:seed:prod-bootstrap --test` | exit 0; `{ settingsInserted: 9 }`; SQL: student 0, domains 0, campus 0   |
| CHECKS                                                                        | exit 0; prettier clean, eslint clean, typecheck ok, 165 tests, build ok  |
| `pnpm e2e`                                                                    | 4 passed                                                                 |
| A5 README trace on a fresh volume (separate compose project, port 55432)      | init script ran; migrate + seed ok; `pnpm test` 165/165; project removed |
| A6 psql as `campus_app`                                                       | audit_log UPDATE/DELETE/TRUNCATE denied; CREATE/ALTER/DROP TABLE denied  |
| `pnpm db:generate` (drift probe) / `drizzle-kit check`                        | "No schema changes" / "Everything's fine"                                |
| actionlint 1.7.12 on `ci.yml`                                                 | 0 errors                                                                 |

**Tests.**

- Passed: 165. Unit 99 (env 9, logger 21, URL guard 33, newId 3, scoped helpers 19, settings registry 14);
  integration 66 (harness + DDL denial 12, schema constraints/triggers 40, seeds/tx/scoped 6, settings
  store 5, prod-bootstrap 2). E2E 4.
- Failed: none.
- Not run: CI on GitHub (not pushed, G13).

**Known defects.** None open.

**Decisions and deviations.**

- Init script stays under `infra/docker/postgres/init/` (plan.md §7.4), not `docker/`.
- UUID v7 generated in the app (`uuid` 14): PostgreSQL 17/16 have no native `uuidv7()`. No DB default
  for ids, so an insert without an id fails loudly.
- `batch_status` = active/graduated/archived; `field_audience` = members/campus_admin/super_admin
  (plan.md gives no values). `batch` unique uses `NULLS NOT DISTINCT`.
- `audit_log`: `at` instead of created/updated_at (append-only); no FKs so rows outlive purged users.
- Enrolment triggers enforce "section ∈ batch" always and "batch ∈ student's campus" for active rows
  (inactive rows are transfer history), plus reverse-side checks on student/batch/section moves.
- Settings registry excludes domains, scoring/category thresholds and OSS policy (own tables) and
  deferred items (runner limits, anonymous retention, opportunity-source cadence).
- `seed:prod-bootstrap` CLI lives in `@campus-msot/core` (core owns the registry; db must not import
  core). DEMO students are `invited`; DEMO handles are never ownership-verified.
- Role names `campus_owner` / `campus_app` are referenced by migrations: production must use them.

**Owner inputs needed.** None for Phase 3. Still open from the plan: OQ-01 (production domains),
OQ-02b (campus names; "Rathinam · Bangalore (confirm)"), OQ-03 (roll-number uniqueness).

**Setup, migration and seed actions.** Existing volumes from Phase 1: run the init script once
(command in README "Database"). Then `pnpm db:migrate && pnpm db:seed:dev`. The old empty
`msot_dev` / `msot_test` databases on the local volume are unused and were left in place.

**Next phase.** Phase 3, Frontend foundation. Prerequisites: Phase 1 PASS and Phase 2 PASS (met).

### Phase 1: Repository baseline and monorepo foundation (PASS, 2026-11-27)

**Owner decision.** OQ-17 answered at Prompt 1.1: _proceed with the new monorepo at the repo root;
legacy code stays recoverable from commit `9b79ad9`_. No legacy file was restored, deleted or committed.

**Prompts completed (evidence).**

| Prompt | Result | Evidence                                                                                                                    |
| ------ | ------ | --------------------------------------------------------------------------------------------------------------------------- |
| 1.1    | READY  | Baseline matched (84 D, 3 untracked docs); Node v24.19.0, pnpm 11.24.0, Docker 29.9.3 / Compose v5.7.0; OQ-17 answered.     |
| 1.2    | Done   | `pnpm install` created `pnpm-lock.yaml`; `format:check`, `lint`, `typecheck` exit 0.                                        |
| 1.3    | Done   | CHECKS exit 0; `pnpm dev`: `GET /` 200 with heading, `GET /api/health` 200 JSON; worker exits 0 on SIGTERM and SIGINT.      |
| 1.4    | Done   | `docker compose ps`: db and mailpit healthy; CHECKS exit 0; `pnpm e2e` 4/4; actionlint 1.7.12: 0 errors; secret scan clean. |
| 1.5    | PASS   | Clean-state run in a fresh-clone copy (frozen install, CHECKS, E2E) plus the full flow trace below.                         |

**Deliverables.**

- Root: `package.json` (scripts, `packageManager: pnpm@11.24.0`, `engines.node >=20.9`),
  `pnpm-workspace.yaml` (`allowBuilds: { esbuild: true }`), `pnpm-lock.yaml`, `tsconfig.json`,
  `eslint.config.js`, `vitest.config.ts`, `playwright.config.ts`, `.editorconfig`, `.nvmrc` (24),
  `.prettierignore`, `.gitignore` (extended), `README.md`, `CLAUDE.md`, `.env.example`,
  `docker-compose.yml`, `.github/workflows/ci.yml`.
- `apps/web`: Next.js 16.4.6 + React 19.3.1, Tailwind v4 with the legacy tokens, honest "under
  construction" `/`, `GET /api/health` → `{ status, version, time }`, env validation in
  `instrumentation.ts`.
- `apps/worker`: structured "worker idle" heartbeat, fail-fast env, graceful SIGTERM/SIGINT shutdown;
  tsx in dev, esbuild bundle in production.
- `packages/config`: `tsconfig.base.json`, ESLint presets (`base`, `nextjs`), Prettier config, Zod env
  loaders `loadServerEnv` / `loadPublicEnv` (`@campus-msot/config/env`).
- `packages/core`: pino logger with key redaction (`@campus-msot/core/log`).
- `packages/db`, `packages/integrations`: empty skeletons (nothing exported yet).
- `infra/docker/postgres/init/01-create-test-database.sql`, `e2e/smoke.spec.ts`, `docs/adr/0001–0005`,
  `PHASE_HANDOFF.md`, this file.

**Commands and results (final audit run, 2026-11-27).**

| Command                                                       | Result                                                         |
| ------------------------------------------------------------- | -------------------------------------------------------------- |
| `pnpm install --frozen-lockfile` (fresh-clone copy)           | exit 0                                                         |
| `docker compose up -d` → `docker compose ps`                  | db (Postgres 17.12) healthy; mailpit (v1.34.0) healthy         |
| CHECKS (`format:check && lint && typecheck && test && build`) | exit 0 in the repo and in the fresh-clone copy                 |
| `pnpm e2e`                                                    | 4 passed (desktop-chromium and mobile-390; dev and CI modes)   |
| `pnpm dev` + curl                                             | `/` 200 (heading present); `/api/health` 200, 3 keys, no-store |
| worker start → SIGTERM                                        | exit 0, "worker stopping" → "worker stopped" logged            |
| `docker run rhysd/actionlint` on `.github/workflows/ci.yml`   | 0 errors                                                       |
| `rg -n "TODO\|FIXME\|XXX\|lorem\|mock" apps packages`         | no matches                                                     |

**Tests.**

- Passed: 30 unit tests. Env loader, 9 tests: valid, missing, invalid, production rules, no value
  echo, public/server separation. Logger, 21 tests: key matching, nested/array/cycle redaction, child
  bindings, levels. Plus 4 E2E (2 specs × 2 viewports).
- Failed: none.
- Not run: integration tests (none exist until Phase 2); CI workflow not executed on GitHub (not
  pushed, G13).

**Known defects.** None open.

**Decisions and deviations.**

- **ESLint 9**, not 10: `eslint-config-next@16.4.6` depends on React, jsx-a11y and import plugins that
  do not support ESLint 10.
- **TypeScript 6.0.3**, not 7: typescript-eslint supports only `<6.1`.
- **Single-file test command** is `pnpm test path/to/file.test.ts`; pnpm 11 passes `--` through
  literally, so plan.md §7.4's `pnpm test -- path` runs every test.
- **One root `.env`** for web, worker and Compose. Next.js reads only `apps/web/.env*`, so
  `next.config.ts` loads the root file with `process.loadEnvFile`, which never overrides existing
  variables.
- **PostgreSQL 17** locally and in CI. Production needs ≥ 16.
- **UI components in `apps/web/src/components/ui`** (ADR-0001).
- **`README.md` path reused:** the legacy root README (one line, `# campus_msot_org`) was among the
  deleted files. Prompt 1.2 required a new root README, so git shows `M README.md` instead of `D`.
  No legacy content was restored.
- `apps/web/AGENTS.md` is generated by `next dev` (Next 16 docs warning) and kept.
- `IMPLEMENTATION_STATUS.md` was reformatted by Prettier (whitespace only) in Prompt 1.2 before this
  rewrite.

**Owner inputs needed.** None for Phase 2. Optional: tag `9b79ad9` as `legacy-v0` (plan.md T0.1).

**Setup, migration and seed actions.** `cp .env.example .env` (change `POSTGRES_PORT` and the URLs if
5432 is taken), `docker compose up -d`, `pnpm exec playwright install chromium`. No migrations or
seeds exist yet.

**Next phase.** Phase 2, Data architecture core. Prerequisites: Phase 1 PASS (met); Docker running
with the Compose services healthy.
