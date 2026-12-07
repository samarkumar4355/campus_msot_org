# REPORT — Phase 21 · Prompt 21.4

Date: 2026-12-03 (Asia/Kolkata). Branch `phase-15-progress`; baseline HEAD `6816eb6` (`phase 20`). No commits, staging, push, deployment or non-local database operations.

Audit status: **PASS — P21-AC-1…5 are met.**

## Precheck and inspection

Re-read prompts.md §0 and Phase 21, plan.md §11.11, §14.3 and title visibility §4.5, IMPLEMENTATION_STATUS.md and PHASE_HANDOFF.md. The initial 71 changed/untracked paths matched the 21.3 handoff. Reverified the preceding deliverables with **5 files / 25 tests** and **AUTHZ 19/19** before repairs. Evidence: `/tmp/p21-4-precheck.log`, `/tmp/p21-4-precheck-authz.log`.

Inspected the full tracked diff and untracked implementation, tests, migration and snapshot. Each overview panel executes one campus-scoped SQL aggregate; no student fetch-all aggregation. Top lists and previews are bounded in SQL. Shared follow-up predicates keep the overview, roster drill-down, full list and CSV consistent. Campus selection is enforced by branded scopes; title and student/HQ privacy rules apply before reason or diff serialization. Audit history retains insert-only application permissions. Migration snapshot 0037 changes only snapshot identity/parent and the two nullable user activity timestamps.

## Behaviour delivered: repairs and browser trace

1. The activity tile counted 30 days but linked to an unfiltered feed. Added a validated `recentDays` list filter, applied in SQL and CSV, and linked both campus/HQ activity tiles to their matching window. Filters preserve the shortcut; explicit IST date filters replace it. A fixture checks an old local entry, a recent local entry and a recent foreign-campus entry, overview/feed count parity, CSV scope and explicit-date override. Regression failed before repair (`/tmp/p21-4-activity-red.log`); focused verification passed (`/tmp/p21-4-window-green.log`, `/tmp/p21-4-focused.log`).
2. A foreign-campus override on `/admin` was denied but lacked its `authz.denied` entry. Reused the existing audited operational scope helper for the overview. The combined browser trace reproduced the missing entry before repair (`/tmp/p21-4-home-red.log`) and now asserts persisted denial evidence.
3. Extended the operational browser journey to start at `/admin`, follow the verification backlog, verify a real synthetic pending achievement, assert the saved work status/reviewer/private note, confirm the queued readiness job and reduced backlog, then open/export follow-up and visit team/activity. The same trace checks President academic-reason exclusion, cross-campus page/CSV denial, campus-admin denial at `/hq/audit`, HQ combined filters/export, axe and horizontal overflow. Synthetic queued jobs and child rows are removed during fixture cleanup. An initial extra 20-second readiness-refresh assertion was corrected after checking the intentional 60-second recompute delay; verification itself had succeeded. Production scheduling is unchanged.

## Acceptance evidence

Golden values from the synthetic aggregate fixture, all asserted equal to actual SQL results in `campus-overview.int.test.ts`:

| Panel                | Expected = actual                                                               |
| -------------------- | ------------------------------------------------------------------------------- |
| Students             | Total 6; active 3; inactive 1; invited 1; remaining student graduated           |
| Profile completion   | Eligible 4; complete 2; 50%; two missing each required link                     |
| Readiness            | Average 60; Ready/Almost/Needs Work each 1, with matching batch splits          |
| Coding               | LeetCode 2/3 (66.7%); GitHub 1/3 (33.3%); per-batch leaders match stored scores |
| Open source          | Open 1; merged 3; closed-unmerged 2; contributing students 1                    |
| Verification         | Pending 3; oldest 10 days; older than seven days 2                              |
| Opportunities/events | Two eligible deadlines; one upcoming campus event                               |
| Follow-up            | Two students, matching roster/full-list predicates                              |
| Activity             | One recent local action; old and remote actions excluded                        |

The fixture also checks the foreign campus separately under HQ, selected-campus HQ parity, one SQL statement per panel, empty/null states and SQL top-five/preview limits. These are test expectations, not static application statistics.

| Criterion | Evidence                                                                                                                                                                                    | Result |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| P21-AC-1  | All nine overview panels; SQL aggregate fixture expectations and foreign-campus isolation; every tile destination; selected-campus HQ read-only view; visible text tables accompany charts  | PASS   |
| P21-AC-2  | Every reason code and next step, deduplication, assessment/platform details, shared count/list/CSV predicates, President/VP/HQ/student privacy cases, strict attendance threshold below 75% | PASS   |
| P21-AC-3  | Active campus-admin grants, titles/names and real persistent login/activity timestamps; unknown values explicit; no mutation controls                                                       | PASS   |
| P21-AC-4  | Campus feed and redacted HTML/CSV, HQ all-campus feed/filters/export, unknown/nested/private metadata excluded from campus output, academic diffs HQ only, insert-only permissions          | PASS   |
| P21-AC-5  | Fresh DB-CHECKS, CHECKS, AUTHZ and full E2E                                                                                                                                                 | PASS   |

## Checks run

Tests added/changed: activity window/CSV and explicit-date fixture, overview link/preserved-filter presentation assertions, and combined verification/export/denial browser trace.

Focused repair checks: **5 files / 26 tests passed** (15.49 seconds); the audit-window presentation assertions also passed **3/3** (1.73 seconds). Focused overview/operational browser journeys passed **4/4 in 1.4 minutes**, including the real verification decision and denial audit. No failed run is counted as a passing gate.

The complete final sequence exited **0**, with frozen implementation source:

| Gate      | Commands actually run                                                                                                                           | Actual result                                                                                                                                   |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| DB-CHECKS | `docker compose up -d`; `pnpm db:reset:local && pnpm db:migrate && pnpm db:seed:dev && pnpm db:seed:prod-bootstrap`; full tests in CHECKS below | PASS; guarded disposable local database, migration 0037, DEMO seed and active settings/scoring configuration                                    |
| CHECKS    | `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build`                                                                   | PASS; **124 files / 1,258 tests** (187.97 seconds), formatting, lint, strict typechecking and web/worker builds                                 |
| AUTHZ     | `pnpm test:authz`                                                                                                                               | PASS; **19/19** (24.41 seconds)                                                                                                                 |
| E2E       | `pnpm e2e`                                                                                                                                      | PASS; **150 passed / two established mobile gallery skips in 10.7 minutes**; desktop, 390 px mobile and production; zero failing or flaky tests |

Final logs: `/tmp/p21-4-final-{db,checks,authz,e2e}.log`. Focused logs: `/tmp/p21-4-{focused,focused-e2e,window-ui}.log`. Final documentation formatting and whitespace/scope/source/secret scans are recorded below. Screenshots regenerated in this audit and visually inspected: `/tmp/p21-overview-mobile-390.png`, `/tmp/p21-3-followup-mobile-390.png`, `/tmp/p21-3-activity-mobile-390.png`; both viewport variants and HQ audit are also captured by the passing browser journeys. Accessibility and no-overflow assertions pass.

## Final audit checklist

| Items   | Evidence/result                                                                                                                                           |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1–A2   | Source requirements re-read; full tracked and untracked Phase 21 diff inspected, including additive migration/snapshot                                    |
| A3–A4   | Prompts 21.2–21.3 deliverables reverified; all four fresh required gates passed                                                                           |
| A5      | `/admin` → backlog → persisted verification → reduced backlog → follow-up/CSV → team → activity, on desktop/mobile                                        |
| A6      | Foreign-campus aggregates/pages/CSV denied; President receives no academic reason codes in HTML/CSV; campus admin denied `/hq/audit`                      |
| A7      | No fabricated/hard-coded KPI values, TODO/FIXME/debug statements or colour-only information in changed source; SQL-derived tiles and matching text tables |
| A8      | Both regressions reproduced before repair; focused and complete gates rerun successfully                                                                  |
| A9–A10  | No comparison, PDF or deferred module work; no configured secret values or token/private-key markers in changed files                                     |
| A11–A13 | Phase 21 status and latest handoff updated; only 72 intended Phase 21 paths; all changes unstaged, no commits                                             |

## Decisions/deviations, scope and recovery

Decisions/deviations (with reason): the existing audited scope helper and shared list filter were reused to repair the two demonstrated mismatches. No dependency additions, cross-campus comparison, PDF or deferred module implementation. Existing readiness/scoring formulas and privacy defaults remain unchanged. Attendance is flagged strictly below the owner-approved **75%**, with 75% excluded. PR disqualifications take effect immediately in the existing model: the panel honestly reports the absent pending queue as **Not available**, rather than fabricating a count.

Migration 0037 is additive: nullable `user.last_login_at` and `last_activity_at`, backfilled from retained real sessions. On application rollback, retain these columns and all audit/domain history; use a reviewed forward migration for corrections. DEMO seed requires `pnpm db:seed:prod-bootstrap` for active settings/scoring configuration. Only the guarded disposable local database reset is permitted.

Changed files: **12 audit paths**, with **72 total Phase 21 paths**. The 60 inherited paths outside the audit repairs are byte-for-byte unchanged. This prompt's exact files:

```text
IMPLEMENTATION_STATUS.md
PHASE_HANDOFF.md
apps/web/src/app/admin/page.tsx
apps/web/src/components/admin/campus-overview.test.tsx
apps/web/src/components/admin/campus-overview.tsx
apps/web/src/components/admin/operational-views.test.tsx
apps/web/src/components/admin/operational-views.tsx
docs/reports/phase-21-prompt-21.4.md
e2e/campus-operations.spec.ts
packages/core/src/dal/audit-feed.ts
packages/core/src/dal/campus-operations.int.test.ts
packages/core/src/list/operations.ts
```

The complete phase/audit inventories are saved in `/tmp/p21-4-changed-paths.json`. All **64 TS/TSX files plus migration SQL** match `/tmp/p21-4-source-hashes.json`, frozen before the final gates. The snapshot delta is limited to identity/parent and two nullable timestamp columns. Final scans check eight configured secret values without printing them; no matches, token/private-key markers, TODO/FIXME/debug statements, excluded-feature paths or whitespace errors. Next/Playwright configuration and dependencies match HEAD. Branch/HEAD remain `phase-15-progress` / `6816eb6`; nothing is staged.

Open issues / blockers: none for Phase 21. The absent pending PR queue is the existing model limitation described above, not fabricated data or an added lifecycle.

Owner inputs still needed: none for Phase 21; existing OQ-04/OQ-12 defaults remain in force.

Next prompt readiness: **READY — Phase 22 Prompt 22.1 in a fresh chat; reverify Phase 21 before implementation.**

PHASE 21 PASSED — you may start Phase 22 in a new Claude Code chat using its Phase Kickoff prompt.
