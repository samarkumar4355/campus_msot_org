# REPORT — Phase 21 · Prompt 21.2

Date: 2026-12-03 (Asia/Kolkata). Branch: `phase-15-progress`. Baseline: `6816eb6` (`phase 20`). No commits, push, deployment or non-local database operations.

## Prerequisite verification — Prompt 21.1

Read prompts.md §0 and Phase 21; current implementation status/handoff; plan.md §11.11, §14.3, §4.5, §5.4 and §5.5. Initial HEAD `520f11d` and 56 uncommitted Phase 20 paths matched the handoff. Those paths were committed externally as `6816eb6`, leaving a clean baseline before implementation.

Guarded local reset, migration through 0036, DEMO seed and settings/scoring bootstrap passed. CHECKS passed formatting, lint, typecheck, **118 files / 1,229 tests**, web/worker builds; AUTHZ **17/17**; full E2E **146 passed / two established skips in 11.8 minutes**. No Phase 21 code was edited before that prerequisite completed.

Phase 21 scope: campus overview, reason-coded follow-up list and `followup` ListDefinition, read-only team and scoped audit viewers. P21-AC-1 is the overview; AC-2 requires the reason-coded list and academic tiering; AC-3 requires team titles/login/activity; AC-4 requires scoped audit viewers, filters/export and HQ-only academic diffs; AC-5 requires all four check groups. Prompt 21.2 delivers the overview only. The remaining operational views belong to 21.3; comparison and PDF work remain later phases.

## Behaviour delivered

Nine aggregate functions use one scoped SQL statement each. No panel fetches an entire student list for client-side aggregation. Results have explicit Zod-derived DTO types. Administrative scope and requested campus are validated before querying; HQ selects exactly one campus without narrowing its authorization Scope.

| Panel                | Definition and drill-down                                                                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Students             | All-status total, active, inactive, invited; explicit roster status filters                                                                                              |
| Profile completion   | Active/invited roster; all nine required fields, four missing-link counts; existing completion filters                                                                   |
| Readiness            | Active enrolments; average of computed scores, three categories, unscored and per-batch split; category/batch list filters                                               |
| Coding participation | Six platforms; linked percentages among active students, SQL top five per platform/batch with current measured scores; platform roster, ranking and student-detail links |
| Open source          | Qualifying open/merged/closed-unmerged totals, contributing and synced active/enrolled GitHub students; metric/contributor filters                                       |
| Verification         | Pending work/corrections and manual-stat submissions; oldest age and strictly older than seven days; matching queue filters                                              |
| Opportunities/events | Published deadlines within seven days, respecting global targeting; upcoming campus events; bounded next-five lists and filtered destinations                            |
| Follow-up            | One count per active/invited student, shared with roster `needsFollowup`; no duplicate counting across flags                                                             |
| Activity             | Last-30-day campus actions; latest eight metadata rows, no before/after or private payloads                                                                              |

The shared overview renders StatTiles, responsive Recharts and explicit HTML text/table equivalents. HQ opens `/hq/campus-overview` from `/hq` after selection; the overview itself has no mutation controls. Unknown scores/percentages remain Not available, real zero counts remain zero, and loading/empty states are provided.

Roster platform/follow-up, OSS contributor, event upcoming and opportunity deadline filters support the links. Existing CSV exports reuse their list definitions. HQ event/opportunity destinations honor the selected campus.

## Tests and fixture expectations

Local fixture goldens: students **6 total / 3 active / 1 inactive / 1 invited** (one graduated included only in total); profiles **2/4 complete = 50%**, two missing each required link; readiness **average 60**, one in each category; LeetCode **2/3 linked = 66.7%**, GitHub **1/3 = 33.3%**; OSS **1 open / 3 merged / 2 closed / 1 contributor**; verification **3 pending / oldest 10 days / 2 older than seven**; schedule **2 deadlines / 1 event**; follow-up **2**; activity **1**. Another campus has much larger metrics and is excluded. HQ selecting the local campus returns identical results.

Eight DAL integration cases verify every aggregate, one query per panel, early tamper denial, actual authz actors, top-five limits/order/ranks, empty/null handling, dynamic staleness, assessment types, inactivity, academic title/privacy restrictions, attendance boundary and list parity. Deferred opportunity constraints are explicitly forced before accepting fixtures. Two presentation tests cover the panel inventory, URLs, text equivalents, read-only controls and axe. The generated AUTHZ suite includes the new route and real overview reads. Desktop/mobile E2E follows every rendered overview link, checks fixture counts, private-campus denials, no overflow, axe and HQ selected/all-campus switching.

## Decisions and required repairs

The owner explicitly approved **attendance below 75%**. Attendance exactly 75% is not flagged. This constant is shared by count/list predicates and does not alter readiness scoring. Academic flags also obey title defaults, HQ narrowing and student narrowing.

PR disqualification currently applies immediately and has no pending-state table/queue. The tile explicitly reports **Not available** and links to open-source review; no fabricated zero or new disqualification workflow was added. The Activity tile links to the scoped recent-activity list on the overview. Full audit viewers and reason-coded follow-up/team pages remain in Prompt 21.3.

An initial full implementation E2E stopped after **17 passed, two failed, one interrupted, 130 unrun**. The assessment case retained 25 after an immediate second save of 30; controls were editable while the first save/refresh transition was pending. Inputs/settings/file selection now disable during pending mutations, with a regression that failed before the fix and passed afterward. The new opportunity E2E fixture also violated a deferred campus-target constraint; it now writes the opportunity and target in one transaction, and integration fixtures explicitly validate deferred constraints. `/tmp/p21-first-full-e2e.log` retains this failed run. It is not used as a passing gate.

No schema, seed or dependency changes. Recovery requires only application rollback; retain all existing domain data and audit history. Deferred practice, ingestion, cross-campus comparisons and PDF implementations remain untouched.

A subsequent full run passed 101 cases but was interrupted after one My Work browser assertion expected HTTP 404 and received 200 with the correct not-found UI (one interrupted case, two skips, 45 unrun). The installed Next 16.4.6 `not-found.md:15` documents HTTP 200 after streaming begins, with not-found UI and noindex. Work, club, event and campus dynamic-page denial traces now accept the documented status variants and require the not-found heading, noindex and absence of private response data. No production authorization changed. The independent work service suite passed **11/11**, including peer/cross-campus NOT_FOUND denials and database self-review constraints. The failed run is retained at `/tmp/p21-streaming-full-e2e.log`.

A subsequent complete full E2E returned **147 passed / two established skips / one desktop failure**. Next’s floating development indicator intercepted the Work Delete button; the mobile journey passed. The installed `devIndicators.md` confirms `devIndicators: false` hides the indicator while compile/runtime errors still surface. The development-indicator configuration experiment was reverted after a later run encountered three desktop timeouts (145 passed / two skips / three failed). Next and Playwright configuration are back to the baseline. The Work Delete step now exercises native keyboard activation after verifying no dialog is open and the button is focused; the confirmation and persisted deletion checks remain unchanged. Evidence: `/tmp/p21-indicator-full-e2e.log`. The validation sequence is being rerun with the baseline test-server configuration. The failed configuration experiment is retained at `/tmp/p21-indicator-disabled-full-e2e.log`.

## Checks run — final verification passed

The next complete full run returned **146 passed / two established skips / two mobile failures in 12.7 minutes**. In OSS, an adjacent PR form intercepted the submit pointer; the scoring test edited a field during the duplicate-draft reload and its value was replaced. A focused trace rerun passed all three affected cases. The scoring journey now waits for that reload's load event; the OSS journey verifies focus and uses native Enter submission, retaining all server-validation and persisted-result assertions. Three repetitions of the mobile cases passed **9/9 in 55.7 seconds**. Evidence: `/tmp/p21-mobile-failures-full-e2e.log`, `/tmp/p21-mobile-trace-e2e.log` and `/tmp/p21-mobile-repair-e2e.log`.

The final sequence completed successfully with exit code 0 against the final source:

| Gate                          | Commands actually run                                                                                                   | Actual result                                                                                                                                 |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| DB-CHECKS                     | `pnpm db:reset:local && pnpm db:migrate && pnpm db:seed:dev`, plus `pnpm db:seed:prod-bootstrap`; tests in CHECKS below | PASS; guarded local database only, migrations through 0036, DEMO seed and active settings/scoring configuration                               |
| CHECKS                        | `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build`                                           | PASS; **121 files / 1,241 tests** (176.73 seconds), formatting, lint, strict typecheck, web and worker builds                                 |
| AUTHZ                         | `pnpm test:authz`                                                                                                       | PASS; **18/18** (22.59 seconds)                                                                                                               |
| E2E                           | `pnpm e2e`                                                                                                              | PASS; **148 passed / two established gallery skips in 10.8 minutes** across desktop, 390 px mobile and production; no failures or flaky tests |
| Repeated mobile repair checks | `pnpm e2e e2e/open-source.spec.ts e2e/readiness-config.spec.ts --project=mobile-390 --repeat-each=3`                    | PASS; **9/9** (55.7 seconds)                                                                                                                  |

Final logs are `/tmp/p21-final-{db,checks,authz,e2e}.log`. Earlier focused overview/assessment and Work runs passed **4/4** and **2/2**, respectively (`/tmp/p21-repair-e2e.log`, `/tmp/p21-work-e2e.log`). The work service isolation suite passed **11/11**. Desktop/mobile overview screenshots were visually inspected at `/tmp/p21-overview-{desktop-chromium,mobile-390}.png`; chart text equivalents, axe, every rendered link, HQ selection and layout checks pass in the final full run.

Final source hashes match all **38 changed TS/TSX files**. The final scope contains **41 changed/untracked paths**, including the three reporting files. Secret scans checked eight configured values without printing them; no matches, token/private-key markers, TODO/FIXME/debug statements or whitespace errors were found. Next and Playwright configuration match the baseline, no schema/seed/dependency paths changed, the index is empty, and HEAD remains `6816eb6`.

Changed files: overview DAL/predicates/tests; shared overview/charts; admin home/loading; HQ link/campus-view route/loading; existing roster, OSS, events and opportunities filter surfaces; route manifest and authz matrix; overview E2E and documented streaming-denial assertions in work/club/event traces; explicit scoring reload and native OSS/Work keyboard browser steps; assessment pending-state repair/regression; status/handoff/report.

Open issues / blockers: none for Prompt 21.2. The absent pending-disqualification lifecycle is explicitly represented as Not available, as described above. Phase 21 remains NOT PASS until its remaining prompts and final audit complete.
Owner inputs still needed: none for Prompt 21.2; attendance decision received. Existing OQ-04/OQ-12 defaults remain unchanged.
Next prompt readiness: **READY — Prompt 21.3 may begin; aggregate correctness and scope tests passed.** Prompt 21.3 was not implemented in this prompt. All changes remain uncommitted and unstaged.
