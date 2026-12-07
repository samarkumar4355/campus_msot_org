# REPORT — Phase 24 · Prompt 24.4

Date: 2026-12-04 (Asia/Kolkata). **COMPLETE — Prompt 24.5 READY when invoked.**

## Changed files

- `perf/{run.ts,k6/load.ts,tsconfig.json,README.md}`, root `package.json`/lockfile:
  strictly typed, local production HTTP workloads and guarded DEMO setup/cleanup.
- `packages/db/{seed/demo-data.ts,seed/dev.ts,scripts/seed-dev.ts,test/seed.int.test.ts}`:
  configurable, chunked performance seeds; the ordinary seed remains 300 students.
- `docker-compose.yml`, `infra/postgres/staging.conf`: 200 ms slow-query settings and
  suppression of parameter/error-detail values. Staging is configuration only, not a remote operation.
- `playwright.config.ts`, `e2e/{hardening.spec.ts,support/hardening.ts}` and CI E2E timeout:
  a dedicated production project, generated page coverage, both themes, keyboard checks and
  four-width screenshots. CI has 35 minutes for the expanded suite; GitHub CI was not invoked.
- Small UI repairs in opportunity page components/the saved page, `globals.css`,
  `safe-external-link.tsx`, `academic-grid.tsx`, `assessment-grid.tsx` and `modal.tsx`.
- `docs/qa/keyboard.md`, performance/axe/responsive evidence, this report, status and handoff.
  `prompts.md` restores exactly the two previously verified ADR disposition lines in §15.3.

## Behaviour delivered

The runner builds the production app, validates that runtime and owner connections point to the
same local `_dev` database, and uses only guarded resets. It seeds 1,000 DEMO students for
rankings/search and 10,000 for CSV, issues real credential sessions, and calls the existing private
routes/handler. Synthetic ranking metrics are explicitly `manual`, not provider evidence.
The HQ session uses the established test-only MFA-enrollment fixture convention; genuine MFA
enrollment/challenge forms are separately exercised in the browser suite. Cookies live in a
mode-0600 temporary mount and are removed. Cleanup restores the normal 300-student seed/bootstrap.

The manifest drives production template visits for anonymous/authentication, member, staff campus
admin, student President and HQ audiences. Dynamic IDs/slugs belong to actual fixtures, including
separate own-work records for member and President. A redirect, missing record or wrong destination
cannot silently count as rendered coverage. The programming index's intentional redirect and the
null parallel modal-dismissal slot are explicitly classified; their targets/hosts are checked.
Token forms, all onboarding steps, intercepted profile modal and genuine MFA setup/TOTP/backup
challenge states are included. Axe checks WCAG 2/2.1/2.2 A/AA in light and dark themes after theme
transitions settle. The development gallery retains its existing separate accessibility tests.

Opportunity content now uses its shell's single main landmark. Button links inherit a contrasting
hostname colour. Standalone controls have at least 24 px targets; inline text links and clipped,
unfocused skip links are classified separately, and associated checkbox/radio labels are considered.
Academic and assessment tables become labelled cards below 640 px. Default academic input borders
use the stronger control token. Native Tab reaches row History buttons; arrow/Enter grid movement
and editing remain. Closing academic review restores focus to its trigger, or the grid after a save
disables that trigger. Scores, formulas, privacy defaults and authorization rules are unchanged.

## Performance evidence

Official Grafana k6 **2.4.0**, pinned to
`sha256:d41bb79cd8de5a7ad619b53570e3712633e8bff0937010a5c6c57a4747e7a276`.
Docker uses the existing toolchain without an application runtime dependency; k6 is maintained and
AGPL-3.0 licensed. The maintained MIT-licensed `@types/k6` **2.4.1** is development-only. Usage
reporting is disabled and no cloud output is configured. See [runner documentation](../../perf/README.md)
for primary documentation/license links and exact commands.

Host: Apple M2, 16 GiB RAM; Docker 29.9.3 with eight CPUs / 8,319,705,088 bytes;
Node 24.19.0, pnpm 11.24.0, PostgreSQL 17.12, Next 16.4.6. Measurements are local, warm steady-state
results with five complete warmups per workload, not a claim about production capacity or cold LCP.
`completed_response_ms` includes request/response transfer and complete body receipt, providing a
conservative bound on server response time rather than only the first byte of streamed HTML.

| Workload                        | Dataset / load                                                          | Final result                           | Gate                                             |
| ------------------------------- | ----------------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------ |
| HQ Codeforces rankings          | 1,000 active students; 50 arrivals/s for 60 s; 3,001 completed requests | p95 **21.549 ms**, max 86.646 ms       | p95 < 300 ms; PASS                               |
| Member directory `q=TypeScript` | 1,000 students; 50 arrivals/s for 60 s; 3,001 completed requests        | p95 **41.1075 ms**, max 68.109 ms      | No numeric search SLO specified; all checks pass |
| Authorized student CSV          | Five complete 10,000-row downloads                                      | max **233.795375 ms**, p95 233.1088 ms | Each < 10,000 ms; PASS                           |

Both arrival-rate runs have **zero dropped iterations** and zero HTTP failure rate. Each has
12,004 successful checks; CSV has 20. Responses must be 200, private, contain the expected complete
content, and prove the fixture population/nonempty search or exact CSV row count.
Raw summaries are in [final performance evidence](performance/final/results.json).
The baseline measured 22.4705 / 42.609709 ms leaderboard/directory p95 and 220.8175 ms maximum CSV.
The intermediate pre-mobile-repair run also passed (18.780042 / 44.608958 ms; CSV max 248.460792 ms).
All three runs are retained; these small variations are not attributed to a query optimization.

Actual DAL SQL was captured with bound parameter types and explained using
`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)`. Final execution times were **4.813 ms** for ranking
(50 returned rows over the 1,000-student scope), **9.938 / 11.064 ms** for search count/page,
and **63.211 ms** for the 10,000-row student query.
See [1,000-student plans](performance/final/explain-1000.json) and
[10,000-row plan](performance/final/explain-10000.json).

A partial roster `(roll_no, id)` index was tested within an owner transaction, with three plans
before and after. The planner did **not use it**. Median execution was **50.761 ms without** and
**50.993 ms with** the candidate; the existing active platform/handle index remained in use.
Full scans/hash joins/sorting are inexpensive for these broad result sets. The candidate was
rolled back and its absence asserted before HTTP load. No permanent index or public schema
migration is justified by this evidence. [Index experiment](performance/final/index-experiment.json).

Local PostgreSQL actually reports `200ms`, `0`, `0`, `terse`, `panic` for the five configured logging
settings. A `pg_sleep(0.21)` probe was logged at **217.464 ms**, verifying the live slow-query path.
The staging file must be applied to the selected host during Phase 25; no staging server
was operated. Existing CSV full-result materialization debt remains: meeting the 10,000-row timing
target does not establish streaming/bounded fetch for every export definition.

## Tests added / changed

- Two seed integration cases: 10,000-row chunking/idempotence and invalid dataset sizes;
  default seed content/idempotence regressions remain. Focused seed suite: **8/8**, 21.40 s.
- Production manifest axe coverage, valid dynamic fixtures, both themes and additional mobile
  academic/assessment card states. Final aggregate: **107/107 page modules accounted**, **105 rendered UI modules**, **330 role/state/theme scans**, **zero serious/critical violations**. The two non-rendering page modules and 18 non-page routes are classified explicitly. [Coverage evidence](phase-24-axe-coverage.json).
- Seven genuine browser keyboard journeys: activation/error links, onboarding, My Work,
  verification controls, marks navigation/history/review focus, ranking typeahead/submission and
  390 px opportunity filters. MFA QR/code enrollment and real challenge methods add another case.
- Responsive screenshot/overflow/target assertions for **13 key screens × four widths = 52**:
  member dashboard/directory/work/programming/opportunities; staff overview/verification/students/
  assessments; HQ overview/academics/assessments/rankings. Narrow editable grids additionally assert
  no internal horizontal overflow and pass axe in both themes.
- The [manual keyboard checklist](../qa/keyboard.md) distinguishes automated key sequences from
  unperformed human-only checks. NVDA/VoiceOver remain prelaunch checks; no human screen-reader pass
  is claimed.

## Checks run (actual results)

| Check                                                   | Result                                                                                                                                                     |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1: 24.3 source/runtime prerequisite                    | AUTHZ 28/28; retention/schema 61/61; worker/security E2E 8/8; three captured logs clean; prerequisite hashes match after the two-line documentation repair |
| Focused keyboard/MFA                                    | 8/8, 33.2 s                                                                                                                                                |
| Focused full-manifest/initial responsive                | 8/8, 5.9 min; 107/107 page modules accounted; 318 scans, zero serious/critical; initial 44 screenshots pass                                                |
| Mobile academic grid repair                             | 2/2, 45.1 s                                                                                                                                                |
| Both mobile grids, keyboard and assessment persistence  | 5/5, 1.5 min; six mobile theme scans clean                                                                                                                 |
| Final k6                                                | All three workloads pass; numbers above                                                                                                                    |
| Final DB-CHECKS                                         | Guarded reset, migrate through 0038, 300-student seed and settings/scoring bootstrap pass; full tests below                                                |
| Final CHECKS                                            | Format/lint/strict types; **135 files / 1,360 tests**, **237.29 s**; web and worker builds pass                                                            |
| Final AUTHZ                                             | **28/28**, **36.04 s**                                                                                                                                     |
| Final full E2E                                          | **180 passed / two established mobile gallery skips**, **18.3 min**, zero failures/flaky retries                                                           |
| Dependency audit                                        | Final `pnpm audit --audit-level=high`: no known vulnerabilities; no exceptions                                                                             |
| Final captured-log, source, scope and whitespace checks | Four captured logs clean; 916 frozen source/config hashes match; no new configured secrets or explicit `any`; whitespace clean                             |

Earlier QA attempts exposed fixture/schema errors (campus opportunity targets, import header
metadata, own-work identity, and an incorrect LinkedIn external-account insert), selector errors
around required labels and native macOS select behaviour, and actual landmark/contrast/target/focus
defects. All were repaired without weakening the destination, ownership, coverage or axe assertions.
Initial formatting/import failures were repaired. A preliminary full coordinator was intentionally
terminated during Vitest for the mobile card/Tab repair (exit **143**); it is not a passing full run.
The final coherent coordinator uses `/tmp/p24-4-final-{db,checks,authz,e2e,logscan,audit}.log`.
The earlier `/tmp/p24-4-qa-*.log`, focused logs and interrupted validation logs remain available.

## Final responsive / repository evidence

All **52** full screenshots pass document-overflow and standalone target checks. Narrow academic
and assessment cards also have no internal horizontal overflow and pass axe in both themes.
All four contact sheets were visually reviewed, together with representative mobile directory and
editable-card detail views. Contact sheets show the first 900 px of each full capture, scaled for
comparison: [390 px](../qa/responsive/390.png), [768 px](../qa/responsive/768.png),
[1024 px](../qa/responsive/1024.png), [1440 px](../qa/responsive/1440.png).
The [screenshot manifest](../qa/responsive/manifest.json) records all 52 full image paths,
dimensions and SHA-256 hashes. Full originals remain in local `test-results/` and the configured
CI test-artifact upload when CI is run; no GitHub CI run is claimed here.

All 164 inherited baseline paths remain. There are **56 prompt-owned paths / 212 total dirty paths**;
all **916 frozen source/config hashes** match. Branch `phase-15-progress`, HEAD
`3bf9151c3bf4adc5bf3759652f371b02678f75d6` and index are unchanged. Two existing disposable
Compose password defaults are byte-for-byte inherited; no configured secret was newly introduced.
Final DB inspection finds **300 students, zero hardening-fixture users/students, no experimental
index**, and 200 ms query logging. Test/browser workers and owned web servers stopped. Detailed
local evidence: `/tmp/p24-4-final-state.json`, `/tmp/p24-4-source-audit.json` and
`/tmp/p24-4-cleanup.json`.

Development screenshot runs emitted hydration diagnostics whose differing attributes were the
Playwright screenshotter's temporary caret styles; the installed screenshotter sets and restores
those styles. The captured logs pass the privacy scan. Existing pg deprecation warnings remain.

## Decisions / deviations

No application cache or security-policy change was needed. The index candidate was rejected on
measured plans. The image/type dependency choice and warm local measurement limits are documented
above. Browser authentication fixtures are not substituted for the separate real authentication
flow tests. No performance deviation needs owner acceptance because both specified targets pass.
No commit, push, deployment or non-local database operation was performed.

## Open issues / owner inputs

No new owner decision is needed for 24.4. OQ-23 stays off. OQ-24 legal approval of the two-year
deactivated-contact retention default remains open. Preserve the recorded plaintext Better Auth
lookup-key storage deviation, nine historical credential-matrix approximations, CSV materialization,
ADR-0007 RLS and ADR-0008 hash-chain deferrals for the final audit. Existing pg client deprecation
warnings, two intentional mobile gallery skips and real Codeforces provider dependence remain.

## Next prompt readiness

**READY for Prompt 24.5 when invoked.** P24-AC-4 and P24-AC-5 deliverables pass, and all P24-AC-6 checks pass. Phase 24 remains IN PROGRESS; only 24.5 may mark the phase PASS. No work on 24.5 or Phase 25 has started.
