# REPORT — Phase 13 · Prompt 13.3

Date: 2026-11-29 (Asia/Kolkata). Branch `main`, base `3b89bf0`. Changes remain uncommitted.

**Changed files:**

- `apps/web/src/app/app/me/work/`: list, new and detail pages; detail authorization layout; loading and error states. Profile page links to My Work.
- `apps/web/src/components/work/`: kind-specific form, lifecycle controls and list skeleton.
- `apps/web/src/lib/work-{fields,form,actions,page}.ts`: shared field definitions, strict FormData decoding, audited domain-action bindings, scoped/projected page loaders.
- `packages/core/src/work/{store,submit-new,index}.ts`: own-work listing and atomic create-and-submit composition.
- Route manifest, authorization matrix, work integration tests, form unit tests, `e2e/work.spec.ts`, status and handoff.
- Existing uncommitted 13.2 schema/domain work is preserved. No new migration or dependency in 13.3.

**Behaviour delivered:**

- My Work groups verified, in-review (including corrections), needs-fixing and draft submissions, with counts, kind filters and links to each submission.
- All six kinds have forms. Project live HTTPS URL is required, repository URL optional, tech tags limited to 15, descriptions limited to 160/4,000 characters. Proof links use the core `safeHttpsUrlSchema`; external display uses `SafeExternalLink`. There are no file inputs or upload routes.
- Draft save/submit, pending/rejected edit-and-resubmit, pending withdrawal, non-verified soft deletion with confirmation, and verified correction requests use the existing audited actions. New submissions create and submit in one transaction; failed submission auditing rolls back the draft too.
- Detail shows submitted content, student-visible decision history and mentor rating. Private notes never enter the student DTO. Correction creates a separate version and keeps the verified original current. Existing corrections are linked rather than duplicated.
- Ownership is checked before the detail loading boundary starts streaming, preserving real HTTP 404 responses for peer, missing and deleted submissions. The page independently rechecks ownership on rendering.
- Empty state with next action, layout-specific skeletons, retry/error digest, permission state, pending submit controls and responsive layouts. Reads use current DB data and display update times; they are not cached external-source snapshots.

**Tests added/changed:**

- Three form tests cover missing/non-HTTPS live URL, optional repo, URL normalization, tag/description/team validation, and file/duplicate/server-owned-field rejection.
- Atomic create/submit rollback integration test.
- AUTHZ adds three routes across nine actors plus real own/peer/cross-campus/student-admin loader checks and invalid-ID rejection. Existing seven action probes continue to run.
- Desktop and 390 px E2E: AC-PROF-02 missing URL rejected with no row created; valid live URL and no repo saved; AC-PROF-03 no file inputs across six kinds, no upload endpoint; submit → edit → withdraw → resubmit; rejection reason and private-note exclusion; verification → correction → soft delete; all kinds saved; filters/counts; actual peer/deleted HTTP 404; axe and overflow checks.

**Checks run (actual results):**

- G1: 13.2 work tests **82/82 passed** before implementation.
- Targeted Vitest: **5 files / 100 tests passed**.
- Full Vitest after DB-CHECKS: **86 files / 1,053 tests passed**.
- Standalone `pnpm test:authz`: **14/14 passed**.
- `pnpm lint`, `pnpm typecheck`, `pnpm format:check`, `pnpm build`: passed (web and worker).
- DB-CHECKS: guarded `--test` reset → migrate → DEMO seed passed, followed by reset/migrate before Vitest to keep its rollback fixtures isolated from persistent seed rows. Development DB was not reset.
- Full `pnpm e2e`: **110 passed / two existing mobile gallery skips**, 6.9 minutes. Both My Work viewport journeys pass, including AC-PROF-02/03 and actual HTTP 404 assertions. No Phase 13 test is skipped.
- Final repeat after import/fixture typing cleanup: **1,053 Vitest tests, AUTHZ 14/14, lint, strict types and web/worker build all pass**. Desktop and 390 px screenshots inspected; form/list axe and horizontal-overflow checks pass.
- Final local DB inspection: **zero `demo.work.*` fixture users remain; one existing verified `rishav-raj-genx` GitHub account remains**. No development reset or credential output.

**Decisions/deviations (with reason):**

- DB-CHECKS uses the supported disposable test target to preserve existing real GitHub OAuth verification in development.
- Review decisions in student E2E use the real audited review service with a DEMO reviewer; the admin review UI belongs to 13.4.
- Drafts require complete subtype fields, matching the 13.2 schema contract. There is no schema relaxation for incomplete drafts.
- Found and fixed dropdown reset after server validation and streamed HTTP 200 for inaccessible detail pages. Test setup also needed its required LeetCode handle, unambiguous form locators and cleanup that respects immutable correction parents. Failed-run fixtures were cleaned up by their exact synthetic identifiers.
- Next rejects an unsupported multipart POST to `/api/uploads` with **400** (`Invalid Server Actions request`); GET returns **404**. Both are denial evidence, not an upload integration.
- The first broad E2E run was 108 passed / two existing skips / two failures from the already-loaded old multipart 404 assertion. The fresh full run with the corrected expectation passed. Import-order and test-fixture typing lint errors were fixed before final checks.
- No notifications, verification queue, scoring/impact preview, manual platform stats, rubric settings, commit, push or deployment.

**Open issues / blockers:** None for 13.3.

**Owner inputs still needed:** None for 13.3. Later OQ-13 rubric approval remains separate.

**Next prompt readiness:** READY for 13.4; not started. Phase 13 is not yet PASS; 13.4 and the 13.5 final audit remain.
