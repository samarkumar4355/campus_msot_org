# REPORT — Phase 23 · Prompt 23.2

Date: 2026-12-03 (Asia/Kolkata). Branch `phase-15-progress`; HEAD `3bf9151`. No staging, commits, push, deployment or non-local database operations.

Status: **COMPLETE — Prompt 23.2 completion gate met; Prompt 23.3 READY.** Phase 23 remains IN PROGRESS until its final audit. No Prompt 23.3 implementation has started.

## Precheck

Prompt 23.1 independently reverified Phase 22: guarded dev/test resets, migrations through 0037, DEMO seed and settings/scoring bootstrap; CHECKS 127 files / 1,273 tests (198.77 seconds), AUTHZ 21/21 (25.76 seconds), full E2E 150 passed / two established mobile gallery skips (11.5 minutes). Git matched all 37 inherited paths and 34 frozen source hashes. The runtime registry matched the 22 handoff ListDefinitions. Kickoff wrote no repository files. Evidence: `/tmp/p23-kickoff-{db,test-db,checks,authz,e2e}.log` and `/tmp/p23-kickoff-final-state.json`.

Re-read prompts.md §0 and Phase 23, plan.md §8.3, §9.11 and §14.2, live status/handoff, and the installed Next.js route-handler reference before writing Next.js routes.

## Behaviour delivered

- Generated/reviewed additive migration 0038 creates `export_job`: requester FK, list/format/filters, authorized scope/audience and selected columns, row count/sensitivity, lifecycle, temporary projected document snapshot, PDF `bytea`, timestamps and expiry. Constraints keep ready/file and queued-or-running/snapshot states consistent. Runtime receives DML grants and the existing timestamp trigger.
- `POST /api/v1/exports/[list]/pdf` uses `routeHandler`, same-origin JSON checks, the existing list-export capability, branded module Scope and strict ListQuery. It reuses the CSV definition's unpaginated query and audience columns. Unauthorized/duplicate/unknown/empty column selections fail. Request snapshot, ID-only queue payload and `export.pdf` audit commit atomically.
- The response contains only safe job metadata and polling/download URLs. Up to 2,000 rows uses prompt polling/download. Larger requests return queued mode, render in the same worker queue and persist an idempotent `export.ready` in-app notification. Admin/HQ shells poll owned completion notices. Notification links are constrained to the owner-protected API path; this flow sends no notification emails.
- The worker renders A4, landscape above seven columns, 9-point text, title, campus labels, human-readable filters/sort, IST generated-at and requester name. Explicit pagination repeats metadata, column headers, page n of N and the confidentiality footer. Long cells continue across pages without truncation. Empty exports say “No matching rows”. Selected columns default to the table's currently visible columns on the student list.
- `GET /api/v1/exports/status/[id]` and `/download/[id]` enforce ownership before returning anything. Downloads additionally require ready bytes and current export capability, audience and campus grants matching the request snapshot. Even HQ cannot download another requester's file. Invalid/missing/expired/inaccessible files return 404; anonymous calls return 401. Responses are private/no-store/noindex. Polling never selects document snapshots or PDF bytes.
- Expiry is 24 hours from the request and is never extended by rendering. Both pending and completed content is purged by the dedicated `maintenance.exports.purge` singleton every five minutes. Retries use the existing bounded exponential retry policy; row locking makes rendering/completion idempotent. Final failures clear projected snapshots; retries of completed jobs cannot duplicate notifications. Application code never writes export files to disk.

## Tests and evidence

Five integration tests parse actual generated PDF text with PDF.js. They assert all 237 filtered rows despite page 2/page size 25; every page's metadata/header/footer; A4 portrait and landscape dimensions; no foreign-campus data; invalid and forbidden columns; CSRF denial; requester-only download/status; revoked permissions; exact expiry boundary; byte/snapshot purge and idempotence; final failure cleanup; 2,001 real rendered rows and exactly one queued-completion notification; long cells across pages and an honest empty result. The generated AUTHZ matrix exercises all four new endpoint contracts across its nine identities.

Two real-worker browser journeys (desktop and 390 px mobile) download and parse all 237 filtered rows, exercise selectable columns, assert prompt completion below 30 seconds, verify persisted job/audit records, reject another administrator's download/status and reject expired URLs. They also check no document overflow. Focused run: 2/2 in 36.8 seconds; integration run: 5/5. Logs: `/tmp/p23-pdf-{focused,authz,e2e-focused}.log`.

First and last pages of portrait/landscape synthetic PDFs were rendered with macOS/PDF.js and inspected: legible 9-point text, repeated context and headers, complete final rows, no clipping/overlap, visible confidentiality/page footers. Images: `/tmp/p23-pdf-{portrait,landscape}{,-last}.png`. Browser screenshots: `/tmp/p23-pdf-{desktop-chromium,mobile-390}.png`. Scratch fixtures are synthetic DEMO data, outside the repository.

Failures were repaired, not waived: automatic renderer wrapping omitted early-page footers and overflowed on 2,001 rows; explicit bounded pagination and fixed A4 dimensions corrected both. A worker startup dependency error led to separating rendering jobs from the web registry rather than retaining an unnecessary CSV runtime dependency. Initial route exports exposed the test-dependency argument to Next's context type; thin HTTP wrappers corrected that contract. Browser fixtures now wait for actual sign-in navigation and clear cookies when changing identities. Earlier failures are retained in `/tmp/p23-pdf-pagination-red.log`, `/tmp/p23-pdf-e2e-startup-red.log` and `/tmp/p23-pdf-e2e-login-race-red.log`. Assertions, timeout budgets and retries were not weakened.

## Dependency decision

- `@react-pdf/renderer` **4.9.2**, MIT, recently maintained (registry modified 2026-11-26), is explicitly required for worker PDF generation. React **19.3.1** (MIT; maintained, registry modified 2026-12-03) and `@types/react` **19.3.3** (MIT; type-only, maintained in DefinitelyTyped, registry modified 2026-11-25) support that renderer in core/worker; these versions already exist in the web app. The renderer receives text only: no remote fonts, images, links or filesystem paths from user input. It runs only in the worker rendering entry point. See [renderer releases](https://github.com/diegomura/react-pdf/releases), [licence](https://github.com/diegomura/react-pdf/blob/master/LICENSE) and [pagination documentation](https://react-pdf.org/docs/v3/advanced).
- PDF.js (`pdfjs-dist` **5.6.205**, Apache-2.0; actively maintained by Mozilla, registry modified 2026-11-01), test-only, verifies actual page text/dimensions independently of the generator. Evaluation is disabled; only generated synthetic PDFs enter these tests. Its supported Node range includes this repository's Node 24.19.0 runtime. Source: [Mozilla PDF.js](https://github.com/mozilla/pdf.js).
- `pnpm audit --prod --json` reports an existing moderate `esbuild@0.18.20` path through Better Auth/Drizzle tooling and a critical `cross-spawn@7.0.6` Windows batch-spawn path through config/ESLint dependencies. Both versions exist in HEAD's lockfile; neither advisory path comes from the PDF dependencies. No audit exemption or unrelated dependency override was added. Evidence: `/tmp/p23-pdf-audit.json`. These existing dependency findings remain for Phase 24 hardening.

## Required checks

The first full gate sequence stopped at two expected new-schema inventory failures: 126 files / 1,276 tests passed, two failed (204.65 seconds). The authorization inventory now explicitly classifies `export_job` as internal operations infrastructure, beside `import_job`; a status-payload regression asserts bytes, snapshot, scope, filters and requester are absent. The exact database scope-control inventory now includes the Phase 23 table. The inventory assertions remain intact. Failure evidence: `/tmp/p23-pdf-inventory-red.log`. All final gates are rerun after these corrections.

Final source-frozen sequence passed:

| Gate      | Actual result                                                                                        |
| --------- | ---------------------------------------------------------------------------------------------------- |
| DB-CHECKS | Guarded dev/test resets; migrations through 0038; DEMO seed and settings/scoring bootstrap           |
| CHECKS    | Format, lint, strict typecheck, **128 files / 1,278 tests in 200.43 seconds**, web and worker builds |
| AUTHZ     | **21/21 in 26.35 seconds**; includes four new endpoints across all nine identities                   |
| E2E       | **152 passed / two established mobile gallery skips in 11.6 minutes**; no failed or flaky tests      |

Commands actually run: `pnpm db:reset:local && pnpm db:migrate && pnpm db:seed:dev && pnpm db:seed:prod-bootstrap`; `pnpm db:reset:local --test && pnpm db:migrate --test`; `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build`; `pnpm test:authz`; `pnpm e2e`. The worker runs under Playwright's webServer configuration. Logs: `/tmp/p23-pdf-final-{db,test-db,checks,authz,e2e}.log`.

A read-only local SQL probe after browser cleanup confirms two retained `export.pdf` audits, each with `format=pdf`, `row_count=237` and columns `["rollNo", "fullName"]` (`/tmp/p23-pdf-audit-probe.log`).

Both new browser journeys passed in the complete run: desktop 7.0 seconds and mobile 4.3 seconds. Parsed PDF metadata/rows, requester-only and exact-expiry tests pass; AC-EXP-04 is met. Focused inventory/PDF regression checks also passed 69/69 across three files after the inventory corrections.

All 67 frozen source/config/migration hashes match. All 71 intended paths remain unstaged/uncommitted, comprising 40 Phase 23 paths and inherited Phase 22 changes. Snapshot comparison changes only `public.export_job`; no other table definition changed. Final whitespace, format, configured-secret, TODO/debug and AST explicit-any checks pass. Two scanner text matches were ordinary pre-existing prose containing “: any”, not TypeScript types. Evidence: `/tmp/p23-pdf-{paths,source-hashes,final-scan}.json`.

## Recovery, scope and next prompt

Migration 0038 is additive. On application rollback retain the table and audit records; keep the purge worker active, or run a reviewed expiry-only update that clears `file`/`document` and sets expired for `expires_at <= now()`. Do not drop retained audit/domain tables. Only the guarded local reset script may reset disposable development/test databases.

This prompt delivers the pipeline and one usable student-list integration. PDF menus for every other list, route-to-definition coverage, sensitive-export `requireFreshAuth(15)` and student own-data export are deliberately left for Prompt 23.3. Existing CSV formula escaping and campus/field projection remain unchanged. No deferred integrations or unrelated features were added.

Open Prompt 23.2 blockers / owner inputs: none. Prompt 23.3 readiness: **READY**. Phase 23 final PASS remains reserved for Prompt 23.4.

## Changed files

All 40 Phase 23 paths, compared with the preserved Prompt 23.1 baseline (71 total intended paths including inherited Phase 22 work):

```text
IMPLEMENTATION_STATUS.md
PHASE_HANDOFF.md
apps/web/src/app/admin/layout.tsx
apps/web/src/app/api/v1/exports/[list]/pdf/route.ts
apps/web/src/app/api/v1/exports/download/[id]/route.ts
apps/web/src/app/api/v1/exports/notifications/route.ts
apps/web/src/app/api/v1/exports/status/[id]/route.ts
apps/web/src/app/hq/layout.tsx
apps/web/src/components/exports/pdf-export.tsx
apps/web/src/components/students/student-list-view.tsx
apps/web/src/components/ui/data-table.tsx
apps/web/src/lib/api-export-pdf.ts
apps/web/test/authz/authz-matrix.int.test.ts
apps/web/test/authz/authz.matrix.ts
apps/web/test/authz/export-pdf.int.test.ts
apps/worker/package.json
apps/worker/src/index.ts
docs/reports/phase-23-prompt-23.2.md
e2e/pdf-exports.spec.ts
e2e/support/pdf.ts
package.json
packages/core/package.json
packages/core/src/authz/authz.test.ts
packages/core/src/authz/route-manifest.ts
packages/core/src/authz/testing.ts
packages/core/src/exports/define.ts
packages/core/src/exports/index.ts
packages/core/src/exports/pdf-renderer.ts
packages/core/src/exports/pdf-shared.ts
packages/core/src/exports/pdf.ts
packages/core/src/exports/worker.ts
packages/core/src/notifications/payload.ts
packages/db/migrations/0038_polite_iron_monger.sql
packages/db/migrations/meta/0038_snapshot.json
packages/db/migrations/meta/_journal.json
packages/db/src/job-config.ts
packages/db/src/schema/exports.ts
packages/db/src/schema/index.ts
packages/db/test/schema.int.test.ts
pnpm-lock.yaml
```
