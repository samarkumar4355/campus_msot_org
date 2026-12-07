# REPORT — Phase 16 · Prompt 16.5

Changed files: `packages/core/src/scoring/{impact,test-queue,index}.ts`; GitHub ownership hooks; work, manual-stat, assessment, academic, import, OSS and sync integration tests; `apps/web/src/lib/verification-actions.ts`, `apps/web/src/components/work/review-form.tsx`, `e2e/work.spec.ts`, scoring configuration activation test, and implementation status.

Behaviour delivered: All named input sources enqueue the 60-second singleton student recompute. The review form's **Preview impact** action checks reviewer scope and permission, validates the current item version and review controls, loads current verified inputs, simulates verification with the active config, and returns rounded area and total changes plus any category crossing. Correction previews replace the previous verified version in the simulated inputs. Items that do not directly feed readiness show a zero-change preview. Verification still enqueues a recompute and retains existing audit and notification behaviour.

Tests added/changed: **AC-RDY-02** asserts pending work leaves the score unchanged and approval yields exactly the previewed area, total and category. Correction approval is checked against its preview. **AC-RDY-05** activates changed thresholds and verifies recomputation changes the category with the same total. Integration assertions cover verification and correction decisions, manual-stat verification, assessment upsert/delete/import, academic grid/import, GitHub sync/reclassification/verify/unlink, and Codeforces adapter results. Browser coverage checks the preview and preserved controls on desktop and 390 px mobile.

Checks run (actual results): Guarded DB-CHECKS reset, migrated and DEMO-seeded the disposable test database, then reset/migrated it again before fixtures; **101 files / 1,117 tests passed**. Focused `e2e/work.spec.ts` passed **2/2**. `pnpm test:authz` passed **15/15**. Full `pnpm e2e` passed **128 tests with 2 established skips** (8.3 minutes). Final `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build` passed: **101 files / 1,117 tests**, web and worker builds. `git diff --check` passed.

Decisions/deviations (with reason): The preview uses the live scoring inputs and active config rather than a potentially stale persisted score. Approved corrections replace the older verified item's contribution in the simulation. No scoring formula, schema or dependency changed. The test database was reset after DEMO-seed validation to avoid fixture collisions.

Open issues / blockers: None for Prompt 16.5.

Owner inputs still needed: None. OQ-13 remains on v1 defaults until HQ activates another version.

Next prompt readiness: **READY — Prompt 16.6 may start.** Phase 16 remains in progress and is not marked PASS.
