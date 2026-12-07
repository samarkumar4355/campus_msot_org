# REPORT — Phase 21 · Prompt 21.3

Date: 2026-12-03 (Asia/Kolkata). Branch `phase-15-progress`, baseline HEAD `6816eb6` (`phase 20`). The 41 unstaged Prompt 21.2 paths were preserved. No commit, push, deployment or non-local database operation.

## Precheck

Read prompts.md §0 and Phase 21, current status/handoff, plan.md §11.11, §14.3 and §4.5, and installed Next server/client-component guidance. Prompt 21.2 was reverified before editing: **8 aggregate/scope tests, 2 presentation tests, AUTHZ 18/18 and both overview browser journeys (2/2)**. The current files and runtime matched the handoff. XERJ was attempted with feedback disabled; its local service was unavailable, so inspection used scoped local searches. No repository data or telemetry was sent externally.

## Behaviour delivered

- `/admin` and the selected-campus HQ overview show a bounded reason-coded follow-up preview. `/admin/followup` provides one row per active/invited student, next-step text, name/roll, batch and reason filters, pagination and the registered `followup` CSV list. SQL reason branches are shared with the overview count and roster membership. Missing assessments identify their type; stale/failed sync reasons identify their platform. Academic reasons and filter choices follow title, HQ privacy and student narrowing. Attendance remains **strictly below 75%**.
- `/admin/team` shows active campus-admin grants, title/name and last login/activity, with no grant mutation controls. Persistent timestamps survive logout and session revocation. Unknown timestamps display Not recorded.
- `/admin/activity` reads only the grant's campus audit history. Server projection allows registered, permitted, non-sensitive fields only. Academic diffs, unknown entities, unexpected nested objects, private notes, phone/email and metadata are excluded before HTML/CSV serialization. HQ receives all-campus records, academic diffs and scrubbed context at `/hq/audit`, with actor, action, entity, inclusive IST date and campus filters. Archived/inactive campuses remain selectable. The registered `audit` CSV uses the same scope, filters and projection.
- New routes, live navigation, loading/empty states, date-range validation and the authorization manifest/matrix are connected. Forged campus filters are rejected and audited through the existing authz layer.

## Files and architecture

New list contracts: `packages/core/src/list/operations.ts`. Read models and projection: `dal/campus-operations.ts`, `dal/audit-feed.ts`, and shared `dal/overview-predicates.ts`. CSV registration: `exports/operations.ts`. Web pages: `/admin/followup`, `/admin/team`, `/admin/activity`, `/hq/audit`; shared views and operational page loaders; overview previews and navigation. Fixtures, presentation, AUTHZ and desktop/mobile browser coverage accompany them.

Migration **0037_quiet_next_avengers** adds nullable `user.last_login_at` and `user.last_activity_at`, backfilling only real retained-session timestamps. Successful authenticated viewer resolution updates these monotonically, with a one-minute activity-write threshold, after existing session/MFA checks. Follow-up inactivity consults the persisted activity, so signing out does not turn a recent visitor into an inactive student. No credentials or new accounts are stored. Recovery: retain the additive columns and all audit/domain history on application rollback; use a reviewed forward migration for corrections.

### Changed files (this prompt)

```text
IMPLEMENTATION_STATUS.md
PHASE_HANDOFF.md
apps/web/src/app/admin/activity/loading.tsx
apps/web/src/app/admin/activity/page.tsx
apps/web/src/app/admin/followup/loading.tsx
apps/web/src/app/admin/followup/page.tsx
apps/web/src/app/admin/page.tsx
apps/web/src/app/admin/team/loading.tsx
apps/web/src/app/admin/team/page.tsx
apps/web/src/app/hq/audit/loading.tsx
apps/web/src/app/hq/audit/page.tsx
apps/web/src/app/hq/campus-overview/page.tsx
apps/web/src/components/admin/campus-overview.test.tsx
apps/web/src/components/admin/campus-overview.tsx
apps/web/src/components/admin/operational-views.test.tsx
apps/web/src/components/admin/operational-views.tsx
apps/web/src/components/shells/nav-config.ts
apps/web/src/components/shells/shells.test.tsx
apps/web/src/lib/operational-pages.ts
apps/web/test/authz/authz-matrix.int.test.ts
apps/web/test/authz/authz.matrix.ts
docs/reports/phase-21-prompt-21.3.md
e2e/campus-operations.spec.ts
packages/core/src/authz/route-manifest.ts
packages/core/src/authz/viewer.ts
packages/core/src/dal/audit-feed.test.ts
packages/core/src/dal/audit-feed.ts
packages/core/src/dal/campus-operations.int.test.ts
packages/core/src/dal/campus-operations.ts
packages/core/src/dal/index.ts
packages/core/src/dal/overview-predicates.ts
packages/core/src/exports/csv.ts
packages/core/src/exports/index.ts
packages/core/src/exports/limits.ts
packages/core/src/exports/operations.ts
packages/core/src/list/index.ts
packages/core/src/list/operations.ts
packages/db/migrations/0037_quiet_next_avengers.sql
packages/db/migrations/meta/0037_snapshot.json
packages/db/migrations/meta/_journal.json
packages/db/src/schema/auth.ts
```

## Tests and evidence

Operational integration fixtures cover every reason, one-row deduplication, overview parity, assessment/platform detail, President/VP restrictions, strict 75% boundary, HQ/student narrowing, scope/filter/pagination and empty states, timestamps after session revocation, CSV redaction, inclusive IST day boundaries, archived campus selection and insert-only audit permissions. Projection unit tests reject unknown/nested private payloads; presentation tests cover accessible rows, filters, export links, paging, team read-only controls and redaction notices. The generated AUTHZ suite includes real operational reads, both CSV endpoints and audited campus tampering.

The fixtures caught and repaired an unqualified SQL aggregation alias colliding with the enrolment `reason` column. Reason objects now use explicit field expressions. A logout/inactivity regression failed before persistence was used and passed after repair (`/tmp/p21-3-activity-red.log`). Initial fixture constraint/assertion issues were corrected; failed focused runs are not counted as passing gates. The expanded focused suite passed **5 files / 25 tests**, including nine operational integration cases; AUTHZ passed **19/19** before the final full sequence. The complete final gates below also passed.

The first browser startup exposed a CSV serializer import in the worker through the row-limit constant; extracting `exports/limits.ts` fixed startup without adding a dependency. A focused browser run then caught a missing HQ campus parameter on preview links and a test selector stall. Traces confirmed CSV succeeded; a standalone browser reproduction showed the exact label selector matched zero nested selects while the accessible combobox selector matched one. The test now uses role selectors and bounded action/API timeouts. Interrupted-run fixture contamination was removed with the guarded local reset, and new fixture identities are unique. Evidence is retained in `/tmp/p21-3-{worker-startup-failure,first-focused-e2e,fixture-contamination,label-selector-diagnostic}.log`. The repaired focused browser run passed **4/4 in 1.4 minutes**, covering both new operational and existing overview journeys on desktop/mobile. Screenshots were visually inspected.

Desktop/mobile browser coverage exercises overview preview → filtered follow-up → CSV, team timestamps/read-only controls, projected activity HTML/CSV, cross-campus and President denials, and HQ's combined actor/action/entity/date/campus filters and export. It checks actual persisted timestamps, serialized-payload redaction, axe and horizontal overflow.

## Checks run

The first full CHECKS run returned **1,255 passed / two failed navigation assertions**. Both still expected delivered Phase 21 navigation entries to remain planned. Updated assertions cover the five live route paths and retain a separate future-entry fixture to verify planned links stay hidden; the repaired shell suite passed **10/10**. Logs: `/tmp/p21-3-first-full-checks.log`, `/tmp/p21-3-nav-repair.log`.

The fresh final sequence completed with **exit code 0** against frozen source:

| Gate      | Commands actually run                                                                                                   | Actual result                                                                                                                           |
| --------- | ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| DB-CHECKS | `pnpm db:reset:local && pnpm db:migrate && pnpm db:seed:dev`, plus `pnpm db:seed:prod-bootstrap`; tests in CHECKS below | PASS; guarded disposable local database, migration 0037, DEMO seed and active settings/scoring configuration                            |
| CHECKS    | `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build`                                           | PASS; **124 files / 1,257 tests** (187.85 seconds), formatting, lint, strict typecheck and web/worker builds                            |
| AUTHZ     | `pnpm test:authz`                                                                                                       | PASS; **19/19** (24.18 seconds)                                                                                                         |
| E2E       | `pnpm e2e`                                                                                                              | PASS; **150 passed / two established gallery skips in 11.0 minutes**, desktop, 390 px mobile and production; no failures or flaky tests |

Final logs are `/tmp/p21-3-final-{db,checks,authz,e2e}.log`. Focused logs: `/tmp/p21-3-{focused,reasons,authz,focused-e2e,lint,typecheck}.log`. The final run includes both new operational journeys and all previous overview links, including the fixed HQ campus parameter. Screenshots inspected: `/tmp/p21-3-{followup,activity,hq-audit}-{desktop-chromium,mobile-390}.png`.

This prompt changes **41 paths**; the combined Phase 21 worktree contains **71 changed/untracked paths**, with 30 inherited paths unchanged. All **64 TS/TSX hashes** match the verified source. The final scans found no configured secret values (eight checked without printing), token/private-key markers, TODO/FIXME/debug statements or whitespace errors. Nothing is staged; HEAD is still `6816eb6`. Next and Playwright configuration are unchanged.

Decisions/deviations: the owner-approved attendance cutoff is unchanged. Timestamp persistence is additive because retained sessions alone lose login history on logout. No dependency or deferred/comparison/PDF implementation was added.

Open issues / blockers: none for Prompt 21.3. Phase 21 remains NOT PASS until the mandatory Prompt 21.4 final audit.
Owner inputs still needed: none for Prompt 21.3.
Next prompt readiness: **READY — Prompt 21.4 may begin; academic tiering, redaction and all required gates passed.** Prompt 21.4 was not implemented. Changes remain uncommitted and unstaged.
