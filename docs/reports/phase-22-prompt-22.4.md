# REPORT — Phase 22 · Prompt 22.4

Date: 2026-12-03 (Asia/Kolkata). Branch `phase-15-progress`; baseline HEAD `3bf9151` (`phase 21`). No commits, staging, push, deployment or non-local database operations.

Status: **PASS — P22-AC-1…3 met. Phase 23 Prompt 23.1 is READY in a fresh chat.**

## Precheck and scope

Re-read prompts.md §0 and Phase 22; plan.md §11.12, §11.13, §4.5, §13.7 and §14.2; current implementation status and handoff. Prompt 22.1 reverified Phase 21 with all four gates (124 files / 1,258 tests, AUTHZ 19/19, E2E 150 passed / two established gallery skips). HEAD subsequently advanced externally to `3bf9151` (`phase 21`). The Phase 22 implementation began from a clean worktree at that revision.

The user requested 22.2, 22.3 and then the final audit while work was active. The missing 22.2 implementation was completed first; its correctness/privacy tests and AUTHZ gate passed before report implementation. The final gate sequence verifies both implementation prompts together with the final audit. No subsequent-phase feature is implemented.

## Behaviour delivered

- `/hq` replaces the minimal home with all comparison columns from §11.12, an accessible sticky-campus-column table and horizontal scroll, validated campus/session/year/batch/section/readiness-category/platform/IST-date filters, readiness distribution, immutable snapshot trends and platform adoption charts with text/table equivalents. Existing quarter-end reminders, updating-score state and module links remain available.
- `getHqComparison` performs one SQL aggregate query for all selected campuses. `getHqSnapshotTrends` performs one grouped historical query; neither returns individual student fields. Direct DAL access rejects every non-HQ audience. Empty campuses retain zero counts and explicit unknown denominators/averages.
- Campus selection remains a presentation filter; HQ's branded scope stays `all`. URL filters take precedence over the initial cookie. Changing the top-bar campus synchronizes an existing analytics URL and clears stale campus-specific batch/section/page selections.
- Academic drill-downs load the existing HQ grid and persist `academic.drilldown` with campus, cohort, session and row count before returning individual records. The comparison itself returns only academic averages/percentages.
- `/hq/reports/<key>` and `/admin/reports/<key>` expose all nine reports, each with a filter form, chart and table equivalent, sortable paginated table and full-result CSV through the same SQL query. Invalid report keys return not found. Campus-filter tampering is audited and renders the existing permission-denied state; CSV returns 403. Student access is denied.
- Report 9 reuses the existing follow-up reason branches and field visibility rules. One row per active/invited student contains only permitted names/roll numbers, reason codes and next steps. Staff academic reasons respect field privacy; Presidents/VPs never receive them.

## Report inventory and definitions

| Key after `reports.` | Figures and sources                                                                                                                                                                                   |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `campus-comparison`  | Current students, readiness, linked-platform participation; weekly retained review decisions and median submission-to-decision hours                                                                  |
| `readiness`          | Current batch/year score/category groups plus visible completed quarterly snapshot groups from captured campus/batch/section                                                                          |
| `profile-adoption`   | Current required-field completion and active platform adoption; retained first-completion/link-creation events by month                                                                               |
| `coding`             | Current linked LeetCode/Codeforces/CodeChef participants; latest retained observation per student/platform/month from `coding_metrics_history`, with average rating, problem points and solved totals |
| `open-source`        | Monthly qualifying opened, merged and closed-unmerged events; distinct contributing students and organisations                                                                                        |
| `verification`       | Project/achievement statuses, pending age buckets, recorded decision approval rate                                                                                                                    |
| `opportunities`      | Campus-targeted category counts, roster-match eligibility, deadline status, current bookmarks and Manual source mix                                                                                   |
| `assessments`        | Per-type distinct coverage and latest-entry raw/normalized averages using the maximum preserved at entry                                                                                              |
| `action-required`    | Permitted follow-up reason codes and next steps; deduplicated students                                                                                                                                |

All use `REPORT_LIST`/`ANALYTICS_FILTERS`, `getReport` and registered `REPORT_EXPORTS`. Aggregate rows contain campus/group/period/metric/value/denominator/unit; only report 9 includes projected student/roll/reason/next-step columns. CSV uses the existing UTF-8 BOM, escaping, audience filtering, export limit and audit mechanism. The UI chart explicitly represents its current table page; CSV exports every filtered row without pagination.

## Filter semantics and truthful history

- Current roster is active/invited students on non-archived campuses; inactive/graduated/transferred students are excluded from current aggregates. Session/year use the explicit batch-session year map, with current-session year when none is selected. Platform filters select active linked students.
- Current roster activation/completion/academic statistics describe current state. Comparison date windows apply to metric observations, PR creation, work submissions, listing creation and snapshot capture; snapshot queries retain historical campus/cohort records rather than dropping former students.
- Report dates apply to each report's recorded fact date: review decision, snapshot capture, first completion/link creation, coding capture, each PR event, work submission, listing creation, assessment day, or student creation for current follow-up. Dates are inclusive calendar days in IST.
- The application retains first-completion/link creation events, not every past adoption percentage or historical roster state. The report labels these events explicitly and does not reconstruct unverifiable percentages.
- Bookmark rows have no creation timestamp. Counts are current saves for the selected listing set; no bookmark date is invented. Opportunity eligibility uses roster year/degree/branch and targeting, matching the existing student portal's available roster definition. Other eligibility conditions remain applicant checks. Automated source ingestion remains deferred; Manual is the actual source mix.
- Unknown numeric values remain null/Not available; zero remains a real zero. Snapshot version metadata remains available and the UI explains scoring-rule changes. Scoring formulas and privacy defaults are unchanged. Attendance follow-up remains strictly below the owner-approved 75%.

## Tests and repairs

Focused aggregate/presentation/navigation validation: **4 files / 19 tests passed**. Golden SQL fixtures assert every comparison column and all nine report figures, cohort/date filters, empty campuses, immutable/hidden snapshot rules, no student identifiers/contact fields in aggregate JSON/CSV, full export counts versus pagination, real campus grants, direct member denials and President/staff academic-reason tiering.

Selected expected = actual values: comparison students 3; activation 66.7%; completion 33.3%; readiness 60; LeetCode median 200; Codeforces median 1,200; open/merged/closed PRs 1/1/1; contributors 33.3%; verified projects 1; hackathon points 9; live listings 1; pending verification 1; CGPA 7; backlogs 50%. Reports assert 48 median decision hours; quarterly average 75; LeetCode monthly points 300 with latest observations counted once; assessment coverage 66.7%, average raw score 55 and normalized average 70%.

Focused AUTHZ passed **21/21**. It exercises all nine CSV endpoints against all nine identities, direct comparison denials and actual scoped SQL/CSV, plus persisted `authz.denied` on a foreign-campus export. Focused browser validation passed **10/10 in 1.9 minutes**, covering HQ compare/filter/academic-audit/campus drill-down/report 9/download, all nine report routes, own-campus report 2, foreign-campus page/CSV denial, campus-admin HQ denial and student report denial. Desktop and 390 px screenshots were inspected; axe and no document overflow pass. The final complete E2E run also passed with the last selector/table refinements.

Failures were not waived: fixture snapshot inserts initially violated running/immutability guards; fixture review insertion initially targeted a non-submitted item; an SQL platform alias collided with the enum column; strict fixture identity narrowing/import-order checks and expected navigation order needed correction. A browser trace isolated an exact-label lookup stalled on a nested select label; explicit label associations fixed it. Interrupting that diagnostic run left synthetic rows and caused a retry uniqueness failure; the guarded local reset restored the disposable database. No production guard was weakened. The final source also fixes top-bar/URL campus disagreement, complete current-cohort student drill-downs and tall mobile report rows.

The final audit added an overlapping-session regression: one snapshot student was counted twice (expected 1, actual 2) because the historical session join could fan out. The repair uses one bounded matching batch/session year per snapshot, honoring explicit session selection and deterministic current/latest ordering. The failure is preserved in `/tmp/p22-session-overlap-red.log`; focused repair validation is `/tmp/p22-session-overlap-green.log`. The earlier full run passed CHECKS (127 files / 1,269 tests), AUTHZ 21/21 and E2E 150 passed / two skips, and all gates were rerun after this repair; its logs are retained as `/tmp/p22-before-overlap-{db,checks,authz,e2e}.log`.

The audit also verifies transfer semantics. An initial zero-work expectation was incorrect: migration 0019 deliberately transfers work ownership with the student. The corrected regression asserts that ownership, new-campus counts and previous-campus exclusion. Explicit work-campus joins mirror the existing operational DAL without changing the transfer rule. The overlap/transfer comparison fixtures pass together in `/tmp/p22-audit-repairs-green.log`; the interrupted intermediate CHECKS logs are retained as `/tmp/p22-interrupted-overlap-{db,checks}.log`.

An interrupted full Vitest run left persistent test-database fixtures. The subsequent run failed six checks (a worker timeout, duplicate fixture keys and extra fixture/domain rows); that failure is preserved in `/tmp/p22-contaminated-test-db-checks.log`. Integration global setup only migrates. Recovery uses the guarded `pnpm db:reset:local --test && pnpm db:migrate --test` against the separate disposable test database before rerunning unchanged source. No assertion or timeout is weakened.

The next full browser run finished 149 passed / one desktop failure / two established skips. A top-bar campus change after native filter navigation changed the native selection before the client handler was ready, leaving URL/data on the old campus. The component now renders disabled server-side until hydration and disables during transitions; a server/client presentation regression verifies the control, and browser assertions wait for actual URL changes. The hydration presentation suite passed 11/11, and three repeats per viewport passed 6/6 in 3.4 minutes before the complete final gates were restarted. No fixed sleeps, retries or timeout increases were added. This failed run is `/tmp/p22-hydration-red-e2e.log`.

A later complete run passed the Phase 22 journeys but failed six broader cases: the browser reported `ERR_NETWORK_IO_SUSPENDED`, navigation/timeouts spanned an apparent host suspension, and the snapshot fixture hit a real FK cleanup race with background sync state. Fixture cleanup now locks its linked accounts in one transaction, removes sync-state/cursor children, then removes those accounts. Application logic, assertions and timeouts are unchanged. A temporary `caffeinate -i` assertion prevents idle sleep only while validation runs. The failed run is `/tmp/p22-suspended-e2e.log`; focused reruns verified all 12 desktop/mobile journeys in 2.0 minutes before the final complete gate sequence restarted under the same temporary idle-sleep guard.

Final filter-contract checks reproduced that an inactive campus disappeared from report options despite being valid in the existing HQ selector (`/tmp/p22-campus-contract-red.log`). Analytics options/current cohorts now follow that same non-archived-campus contract. Browser assertions also reproduced a stale uncontrolled form value after top-bar refresh on both viewports; the form is keyed by its applied filters so displayed controls match returned data. The aggregate/report fixtures passed 10/10 and both desktop/mobile expanded journeys passed 2/2 in 1.4 minutes (`/tmp/p22-campus-contract-{green,e2e-green}.log`), including an inactive campus remaining selected with an empty own-campus report.

## Required final gates

The subsequent full browser run was interrupted by confirmed lid-close sleep: macOS recorded `Clamshell Sleep` at 17:15:05 IST for 552 seconds, followed by wake at 17:24:17. The desktop events test exceeded its timeout while navigating to `/hq`. The idle-sleep assertion cannot prevent lid-close sleep. That run also exposed a mobile locator race during refresh: the CSS selector temporarily resolved two comparison rows, while the accessibility snapshot contained one. The journey now targets the accessible row by its exact campus row-header, preserving every expected count and navigation assertion. The run finished 148 passed / two failed / two established skips in 20.3 minutes; logs are `/tmp/p22-before-accessible-row-{db,test-db,checks,authz,e2e}.log`, with the failing locator evidence in `/tmp/p22-accessible-row-red.md`. The required gates were rerun successfully; neither failure was waived.

The accessible-row repair passed **6/6 in 3.3 minutes**, three complete expanded journeys per viewport (`/tmp/p22-accessible-row-green.log`).

The source hashes are frozen at `/tmp/p22-final-source-hashes.json`; implementation inventory `/tmp/p22-final-paths.json`. Final sequence:

```sh
docker compose up -d
pnpm db:reset:local && pnpm db:migrate && pnpm db:seed:dev && pnpm db:seed:prod-bootstrap
pnpm db:reset:local --test && pnpm db:migrate --test
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm test:authz
pnpm e2e
```

Latest frozen-source sequence, rerun after the user resumed Prompt 22.4:

| Gate      | Actual result                                                                                          |
| --------- | ------------------------------------------------------------------------------------------------------ |
| DB-CHECKS | PASS: guarded local dev/test resets and migrations; DEMO seed; settings/scoring bootstrap              |
| CHECKS    | PASS: format, lint, strict typecheck, 127 files / 1,273 tests in 202.29 seconds; web and worker builds |
| AUTHZ     | PASS: 21/21 in 29.38 seconds                                                                           |
| E2E       | PASS: 150 passed / two established mobile gallery skips in 11.4 minutes; zero failed or flaky tests    |

Final passing logs: `/tmp/p22-completion-{services,db,test-db,checks,authz,e2e}.log`. Historical interruption: the power log records another `Clamshell Sleep` at 17:40:51 IST with subsequent maintenance sleep cycles, causing the prior AUTHZ run to time out (18 passed / three failed, 486.66 seconds); that sequence never reached E2E. Failure is retained in `/tmp/p22-clamshell-authz.log`. The user's resumed request triggered the fresh complete sequence; earlier failed/interrupted checks are not counted as passing evidence.

Final browser traces passed on desktop and 390 px mobile. Both viewport screenshots were visually inspected; axe and document-overflow assertions passed. A read-only SQL probe verified two retained `academic.drilldown` audit entries (one exposed row each) and two `export.csv` entries for `reports.action-required` (two exported rows each): `/tmp/p22-completion-audit-probe.log`. The live registry was recaptured and matched all 22 definitions, including nine reports: `/tmp/p22-completion-inventory.json`. Every source hash still matches the reviewed diff; full diff and hygiene evidence are `/tmp/p22-completion-full.diff` and `/tmp/p22-completion-scan.json`. All implementation remains unstaged and uncommitted.

## Acceptance and final-audit trace

| Criterion | Evidence                                                                                                                                                                                                                                                      | Result |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| P22-AC-1  | Every §11.12 comparison column has a golden fixture expectation; HQ-only DAL; aggregate payload forbidden-value assertions; all filters; sticky campus column; three chart/text/table equivalents; immutable snapshot versions; persisted academic drill-down | PASS   |
| P22-AC-2  | Nine report fixtures and matching `reports.*` definitions; both route families; same query for table and full CSV; golden figures, export counts, campus isolation and title/privacy tests                                                                    | PASS   |
| P22-AC-3  | Fresh DB-CHECKS, CHECKS, AUTHZ and full desktop/mobile/production E2E                                                                                                                                                                                         | PASS   |

- **A1–A3:** Re-read the requirements and inspected the complete tracked diff and new files. Implementation and regression evidence is recorded above; Phase 23 features are excluded.
- **A4/A8:** All required gates passed after repairs. Historical failures remain recorded with reasons; no retries, timeouts, formulas or privacy defaults were weakened.
- **A5:** The expanded browser trace compares campuses, applies filters, drills into the scoped academic grid and verifies its audit row, opens the read-only campus overview, opens report 9 and validates an actual downloaded CSV. A campus admin opens report 2 and sees their campus only.
- **A6:** Browser and generated authorization tests deny campus admins on HQ routes, campus-filter tampering in report pages/CSV, and students on report pages/exports. The direct aggregate DAL also rejects non-HQ scopes before querying.
- **A7:** Aggregate JSON/CSV fixtures exclude individual IDs, names, contact fields and academic detail. Empty and inactive new campuses preserve selected scope and explicit zero/unknown/empty states. Scans find no TODO/FIXME or debug statements in changed source.
- **A9/A10:** No PDF, dependency or migration work; configured secrets and common private-key/token patterns are checked without printing values.
- **A11/A12:** Implementation status and latest handoff are maintained; the handoff inventories all 22 runtime-registered CSV ListDefinitions and explicitly identifies later export gaps.
- **A13:** The intended 37 paths are listed below. Frozen source hashes, unchanged HEAD, no staged changes and whitespace checks passed before sealing the gate. No commits.

## Changed files

All 37 intended paths (34 TypeScript source/test files and three Markdown documents):

```text
IMPLEMENTATION_STATUS.md
PHASE_HANDOFF.md
apps/web/src/app/admin/reports/[key]/page.tsx
apps/web/src/app/admin/reports/loading.tsx
apps/web/src/app/admin/reports/page.tsx
apps/web/src/app/hq/academics/page.tsx
apps/web/src/app/hq/loading.tsx
apps/web/src/app/hq/page.tsx
apps/web/src/app/hq/reports/[key]/page.tsx
apps/web/src/app/hq/reports/loading.tsx
apps/web/src/app/hq/reports/page.tsx
apps/web/src/components/analytics/analytics-views.test.tsx
apps/web/src/components/analytics/analytics-views.tsx
apps/web/src/components/analytics/report-pages.tsx
apps/web/src/components/shells/hq-campus-selector.tsx
apps/web/src/components/shells/nav-config.ts
apps/web/src/components/shells/shells.test.tsx
apps/web/src/lib/hq-campus-filter.ts
apps/web/test/authz/authz-matrix.int.test.ts
apps/web/test/authz/authz.matrix.ts
docs/reports/phase-22-prompt-22.4.md
e2e/boundaries.spec.ts
e2e/campus-overview.spec.ts
e2e/readiness-snapshots.spec.ts
packages/core/src/authz/route-manifest.ts
packages/core/src/dal/analytics-scope.ts
packages/core/src/dal/hq-comparison.int.test.ts
packages/core/src/dal/hq-comparison.ts
packages/core/src/dal/index.ts
packages/core/src/dal/reports.int.test.ts
packages/core/src/dal/reports.ts
packages/core/src/exports/index.ts
packages/core/src/exports/reports.ts
packages/core/src/list/analytics.ts
packages/core/src/list/index.ts
packages/core/src/list/reports.ts
packages/core/test/analytics-fixture.ts
```

## Scope, recovery and gate

No dependency, configuration, schema, migration, seed, PDF or deferred-module changes. No commit/push/deployment/non-local database operation. Application rollback can revert the Phase 22 code; preserve all retained audit, snapshot, provider and domain records. No destructive database rollback is required.

The final scan passed: all 34 source hashes match; exactly 37 intended paths; no staged changes; HEAD remains `3bf9151`; whitespace and formatting pass; no marker/debug/explicit-any or configured-secret/private-key/token hits. Secret values were not printed. The runtime CSV registry contains **22 ListDefinitions**, inventoried in the handoff; unregistered later-phase export coverage is explicitly identified there.

Open blockers / owner inputs: none. Next readiness: **READY — start Phase 23 Prompt 23.1 in a fresh chat and reverify its prerequisite gate.**
