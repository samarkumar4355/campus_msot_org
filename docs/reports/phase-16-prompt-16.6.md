# REPORT — Phase 16 · Prompt 16.6

Changed files: Phase 16 scoring/configuration, loader/job/rank, verification-impact, trigger and test files; audit repairs in `packages/core/src/scoring/{engine,engine.test,as-of,jobs,preview-inputs,index}.ts`, HQ configuration editor/tests, verification preview action, HQ home copy, `IMPLEMENTATION_STATUS.md`, `PHASE_HANDOFF.md`, and this report. The full tracked and untracked diff was inspected. No commit was made.

Behaviour delivered: A pure, versioned seven-area engine with exact plan formulas and rounded explanations; HQ draft editing, sample/all-student preview, audited fresh-auth activation and campus read-only weights; verified-only input loading, current-score persistence, debounced student/full/rank jobs, and queue impact preview. Audit repairs limit each next-step potential gain to the action's component, use the Asia/Kolkata scoring date for worker and preview calls, and save HQ edits before full preview or activation. No scoring formula changed.

Tests added/changed: The audit added tests for IST date rollover and action-specific next-step gains, a UI test proving edits are saved before activation, an HQ integration trace of edited weights → preview → activate → `recomputeAll` → ranks, and an explicit student cross-owner readiness policy denial. Existing AC-RDY-02 tests assert pending work does not change a score and verified project/correction scores equal the previewed area, total and category. Existing AC-RDY-04, AC-RDY-05, AC-OSS-04, loader, trigger, rank/tie/inactive and input-hash tests passed.

## Golden-suite evidence

`pnpm exec vitest run --project unit packages/core/src/scoring/engine.test.ts --reporter=verbose` passed **15/15**, including RDY-GOLD-01 and every listed §13.3 edge case. The worked example's asserted values were:

| RDY-GOLD-01              | Expected | Actual |
| ------------------------ | -------: | -----: |
| Academics                |     10.8 |   10.8 |
| DSA                      |     12.6 |   12.6 |
| Projects & GitHub        |     10.3 |   10.3 |
| CS Fundamentals          |      8.7 |    8.7 |
| Open Source              |      4.0 |    4.0 |
| Hackathons               |      7.5 |    7.5 |
| Communication & Aptitude |      7.4 |    7.4 |
| Total                    |     61.3 |   61.3 |
| Category                 |   Almost | Almost |

The same suite passed Year 1 without CGPA, backlog floor, all missing inputs, GSoC override, changed weights, boundaries **49.9 / 50.0 / 69.9 / 70.0**, half-up rounding, validation, bounded-area/total and determinism cases. It also asserts that a DBMS assessment's maximum isolated gain is **2.6**, not the whole CS-area gap.

## Final audit and runtime

| Gate     | Evidence                                                                                                                                                                                                   |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P16-AC-1 | Exact golden table and edge suite above; formulas are only in `packages/core/src/scoring`.                                                                                                                 |
| P16-AC-2 | Config validation, v1 bootstrap, partial active uniqueness, UI/server rejection of weights totaling 99, one active after activation, `scoring.config_activate` audit, HQ/campus views and AUTHZ pass.      |
| P16-AC-3 | Verified-only loader and AC-OSS-04 tests pass. Current scores, 60-second student singleton, hash short-circuit, 02:30 IST full schedule, five-minute rank debounce and active-only competition ranks pass. |
| P16-AC-4 | Integration assertions cover verification/correction, manual stats, assessment grid/import, academic grid/import, GitHub sync/reclassification/verify/unlink, and Codeforces results.                      |
| P16-AC-5 | Project preview equals approved score; edited weights preview and activate through full recompute and ranks; threshold activation changes category with unchanged total.                                   |
| P16-AC-6 | All four requested gates passed, as detailed below.                                                                                                                                                        |

A running local worker first processed the seeded roster as a **zero-student no-op**, since `seed:dev` creates 300 `invited` students and readiness accepts active students only. After E2E, all 300 DEMO rows were temporarily set to `active` in the local development database. Worker job `readiness.recompute.all` completed with `{changed:300, skipped:false}`: **1.272 s** from start to completion and **1.336 s** from creation to completion. It queued `readiness.ranks` with `start_after - created_on = 300.0 s`. A separately enqueued immediate worker ranks job completed with `{updated:300}` in **0.011 s**; all 300 rows had rank/size, tied at MSOT rank 1 of 300. All 300 rows were restored to `invited`. A cleanup full worker job completed, leaving **zero** current-score rows and **zero** queued/running full jobs. The `Scores updating…` queued-state assertion passes in the integration/browser suites.

Denied-path evidence: AUTHZ **15/15** executes real config save/activate probes as campus admins and denies them; the additional policy integration test denies a student reading another student's readiness while allowing own readiness. No student-facing score route/DTO exists in Phase 16, and a scan of web source found no `msot_rank`/`msotRank` projection. Phase 17 must keep it out of student DTOs unless an explicit HQ visibility setting is implemented and enabled.

Scans: `rg -n "0\\.7|0\\.3|/ 400|/ 300" apps packages --glob '!**/scoring/**'` found only unrelated versions, style constants and comments, with no duplicate scoring formula. `rg -n 'TODO|FIXME' apps packages` returned no matches. The tracked/untracked change list has no `.env`, credential or secret file; changed code/reports contain no secret values. Route/source inventory shows only HQ/campus scoring-config pages and the existing member placeholder/updating message: no readiness dashboard, snapshot schema or snapshot UI was added.

Checks run (actual results): Guarded DB-CHECKS used `pnpm db:reset:local --test && pnpm db:migrate --test && pnpm db:seed:dev --test`, reset/migrated the test database again for fixture isolation, then `pnpm test`: **101 files / 1,117 tests passed** before audit repairs. Final `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build` passed after repairs: **101 files / 1,122 tests**, strict typecheck and both builds. `pnpm test:authz`: **15/15 passed**. `pnpm e2e`: **128 passed, two established skips** in **8.2 minutes**. `git diff --check` passed. The local dev server logged nonfatal hydration/stream warnings during unrelated existing journeys; no E2E case failed.

Decisions/deviations (with reason): The disposable test database was reset a second time after DEMO seed to avoid fixture-key collisions. The local DEMO roster was activated only for the worker timing measurement, then restored and cleaned. The category and seven scoring formulas were retained exactly. No new dependency, snapshot feature, commit, push, deployment or non-local database operation was added. Migration recovery is additive: stop the new queues, preserve config versions/current-score history and audits, and use a reviewed forward repair; do not drop populated tables.

Open issues / blockers: None for Phase 16. Phase 17 must implement the scoped student/admin score DTOs and quarterly snapshots.

Owner inputs still needed: None. **OQ-13 uses v1 defaults until HQ edits and activates another version.**

Next prompt readiness: **READY — Phase 16 PASS; start Phase 17 Prompt 17.1 in a new chat.**
