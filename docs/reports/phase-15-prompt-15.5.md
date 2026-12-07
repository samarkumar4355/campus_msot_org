# REPORT — Phase 15 · Prompt 15.5

Changed files: academic field registry and scoped read DAL; academic record server component; admin/HQ student detail pages and tab shell; member profile loader/page; AUTHZ matrix and integration harness; academic enforcement integration test; academic-read and updated student CRUD E2E coverage; this report, status and handoff.

Behaviour delivered: summary academic fields (CGPA, active backlogs and attendance) are projected only to self, staff campus admins and Super Admins. Detail fields (10th/12th percentages, semester SGPA and MST/UT rows) reach only self and Super Admins. Student-officer campus-admin titles receive no academic record for classmates. The server read DAL validates identity and campus scope before selecting, applies field projection before its DTO is rendered, and omits restricted values rather than serializing placeholders.

Admin student detail has a read-only Academic summary tab when permitted; staff see summary only and HQ sees all permitted detail plus the marks-grid link. Campus admins receive no edit controls. `/app/me/profile` renders the read-only “Academic record (managed by Mirai HQ)” section for a student's own record.

Tests added/changed: core enforcement verifies each registered academic/import/assessment-maximum mutation returns 403 for `caG` and `presG` without changing domain data; peers and cross-campus reads are denied; staff projection, officer omission, self/HQ detail and field-override narrowing are covered. The AUTHZ harness checks `forbiddenKeys` for every audience on live academic DAL data and confirms roster academic-column uploads are denied. E2E covers HQ detail, staff summary, President omission, own read-only record and no response leakage; the existing detail-tab E2E expectation now includes the new tab.

Checks run (actual results):

- CHECKS: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (**97 files / 1,090 tests**) and `pnpm build` passed.
- DB-CHECKS: guarded `pnpm db:reset:local --test && pnpm db:migrate --test && pnpm db:seed:dev --test && pnpm db:seed:prod-bootstrap --test`, then a second guarded reset/migrate before the full suite, passed. Bootstrap inserted 12 missing settings on the disposable database; no non-local database was touched.
- AUTHZ: `pnpm test:authz` **15/15 passed**.
- Focused E2E: academic read desktop **1/1**, assessment desktop **1/1**, student CRUD desktop/mobile **4/4**, and production smoke/theme/prod-only **12/12** passed.
- Full `pnpm e2e` ran **126 cases** and exited non-zero: **109 passed, 2 established skips, 15 failed**. Two now-fixed student CRUD expectations omitted the new tab; mobile Codeforces canary reported degraded external-provider health; 12 production cases received connection-refused after the full-run production server exited. The fixed CRUD journeys and all production cases passed when rerun independently. The full-run server lifecycle and external Codeforces canary remain open E2E infrastructure/provider qualifications.
- `git diff --check` passed.

Decisions/deviations (with reason): no readiness recomputation was added. The existing field registry's hard audience maxima preserve the Phase 20 option for HQ to narrow visibility without allowing a later override to widen it. No dependencies, commits, pushes, deployment or non-local database operations were performed.

Open issues / blockers: the full E2E invocation is not green because of the production-server lifecycle failure and transient live Codeforces canary degradation described above. These do not affect the Prompt 15.5 enforcement suite, whose core, AUTHZ and focused browser evidence pass. Preserve the qualification for final Phase 15 audit.

Owner inputs still needed: none. OQ-11 remains yes: students see their own academics read-only.

Next prompt readiness: **READY**. The completion gate passes: every protected academic and assessment-maximum mutation is denied without database change for `caG` and `presG`, and tiered reads are enforced.
