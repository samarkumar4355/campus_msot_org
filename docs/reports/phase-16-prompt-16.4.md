# REPORT — Phase 16 · Prompt 16.4

Changed files: `packages/db/src/schema/readiness.ts`, migration `0027_quiet_sleepwalker.sql` and migration metadata; `packages/core/src/scoring/{preview-inputs,recompute,jobs,index}.ts`; core academic, assessment, work, account, manual-stat, API-sync and OSS mutation paths; worker registration; member and HQ dashboards; readiness integration and browser tests; schema inventory.

Behaviour delivered: `readiness_score_current` stores the seven rounded areas, total, category, explanation, config version, input hash, computed time and rank/size fields. The loader reads official current-session academics and latest assessments, verified current-version work, allowed platform provenance, and qualifying merged external PRs from a verified GitHub account. Input mutations enqueue a per-student job with a 60-second singleton delay. Unchanged input hashes skip score writes. The all-student job runs nightly at 02:30 Asia/Kolkata and on config activation; inactive scores are removed. A single window-function SQL statement assigns competition ranks and population sizes for batch, campus and MSOT, plus MSOT rank within year. Member and HQ dashboards show “Scores updating…” while a full job is queued or running.

Tests added/changed: Eight readiness integration tests cover official/current-session and latest-assessment inputs, platform provenance and pending values, verified work, **AC-OSS-04** PR qualification, inactive-student exclusion, input-hash short-circuit, job delays/schedule/updating state, and tied competition ranks. Existing mutation suites exercise the event hooks. The dashboard updating indicator is covered on desktop and 390 px mobile.

Checks run (actual results): Guarded test DB reset, migration, DEMO seed, second reset and migration passed; `pnpm db:migrate` also passed for the local development DB. The first full test run found a schema-inventory expectation missing the new table; after that test was corrected, the final `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build` passed: **101 files / 1,115 tests**, web and worker builds. Focused mutation/readiness suites passed **5 files / 26 tests** and **2 files / 8 tests**. Full `pnpm e2e` passed **128 tests, 2 established skips** (8.9 minutes). `git diff --check` passed. The local worker schedule was verified as `30 2 * * *` in `Asia/Kolkata`.

Decisions/deviations (with reason): The config schema accepts only the specified `current_session` MST/UT window and 365-day contribution window until another rule is defined, so the loader cannot silently score an unsupported alternative. No scoring formula changed. The migration is additive; recovery is to stop the new jobs, back up current scores, then remove the new table and its indexes only if a rollback is required. No dependency was added.

Open issues / blockers: None for Prompt 16.4. The current-score display and quarterly snapshots remain in later Phase 16 prompts.

Owner inputs still needed: None. OQ-13 continues to use v1 defaults until HQ activates a new version.

Next prompt readiness: **READY — Prompt 16.5 may start.** Phase 16 remains in progress and is not marked PASS.
