# REPORT — Phase 13 · Prompt 13.5

Date: 2026-11-29 (Asia/Kolkata). Base `main@3b89bf0`; intended Phase 13 changes remain uncommitted. Final audit PASS.

Changed files: the Phase 13 schema, domain, My Work, verification/notification/CSV, student tabs and their tests; scoped loading boundaries, shared student-tab constants, shell navigation assertions and final documentation. See the 13.2–13.4 reports for implementation inventories.

Behaviour delivered: all six work kinds, required HTTPS proofs without uploads, strict state transitions and limits, versioned corrections, campus-isolated review queues, recipient-only in-app/email decisions, private-note isolation and exportable verification lists.

## Acceptance evidence

| Criterion | Evidence                                                                                                                                                                                                                                                                                                                                                  |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P13-AC-1  | Migration 0019 contains all eight §9.6 tables, URL constraints, requested indexes, subtype/campus guards, and reviewer-versus-student-user trigger. Integration tests exercise missing live URL, optional repo, missing certificate URL, invalid subtype/reviewer/version and transfer propagation.                                                       |
| P13-AC-2  | `work.test.ts` exercises every status/event pair, including illegal transitions and deleted/archived guards. Domain/concurrency tests exercise edits, limits, duplicate decisions and corrections. Browser flow traces draft edit/submit/delete; pending edit/withdraw/review/delete; rejected edit/delete; correction request/approval/rejection/delete. |
| P13-AC-3  | Desktop/mobile My Work journey asserts no live URL fails, optional repo saves, six forms have no file input, safe proof links, grouped counts, filters, empty state and owner-only detail.                                                                                                                                                                |
| P13-AC-4  | Scoped registry reads, all filters, previous decisions, kind-specific controls, setting-backed rubric and owner denial. AUTHZ forbiddenKeys are applied to a real student review projection. Browser checks own-review suppression, private-note absence and actual cross-campus HTTP 404.                                                                |
| P13-AC-5  | Migration 0020, bell/list/read action, atomic review+notification+job; ID-only worker payload; normal retry idempotency. Browser receives a correction email through the real worker/Mailpit and checks private-note absence.                                                                                                                             |
| P13-AC-6  | Admin/HQ Work/Achievements/Certificates tabs and registered `verification` CSV using the same ListDefinition/filters. Browser verifies CSV output, campus selection and both console tabs.                                                                                                                                                                |
| P13-AC-7  | CHECKS pass: 88 files / 1,058 tests; format/lint/types and web/worker builds pass. DB-CHECKS and no-schema-drift check pass. AUTHZ 14/14 pass. E2E: 110 passed / 2 established mobile gallery skips (7.2 minutes).                                                                                                                                        |

## Repairs and scope review

- Split notification payload schemas from service imports to remove a production-build module initialization cycle.
- Normalized empty optional review fields and retained error values; rejection errors now report the actual constraint. Browser assertions wait for the specific validation response before retrying.
- Moved shared student-tab constants out of the client component so server pages can evaluate them.
- Moved admin/HQ loading boundaries below existing feature segments to preserve real queue 404 responses, rather than a 200 containing a not-found screen.
- Connected the HQ queue to the existing campus cookie and cleared stale queue parameters when changing campus.
- Generalized review control decoding through the registered adapter; no project/certificate branch is required in the shared action.
- Verified submission timestamps for review states and the specified rejected-correction → pending resubmission path with correction parent linkage.
- Corrected post-approval correction copy and updated navigation expectations for the delivered routes.

The final regression run also found a notification bell accessible-name mismatch; its visible label now matches the accessible name. An interrupted browser run left only DEMO Codeforces fixtures behind; those exact fixtures were removed before re-verification. A clean complete run then exposed fallback-IP rate-limit leakage across desktop authentication tests; their fixtures now use an isolated documented test IP, and the desktop/mobile auth trace passes 10/10.

No impact-preview/scoring implementation, manual-stat implementation, upload input/handler, new dependency, TODO/FIXME or credential was added to the Phase 13 implementation. Synthetic fixtures are local and use `.test` accounts. Generated migration snapshots are checked against the schema; `pnpm db:generate` reports no changes. Application/database recovery is additive and preserves history.

Tests added/changed: state-machine matrix, domain/SQL/concurrency, real AUTHZ projection, queue/notification transaction and scope checks, worker retry and comprehensive desktop/mobile journeys. No Phase 13 test is intentionally skipped.

Checks run (actual results): guarded DB-CHECKS (`db:reset:local --test`, migrate, DEMO seed, then reset/migrate) pass; `pnpm db:generate` reports no changes. CHECKS pass: 88 files / 1,058 tests; format/lint/types and web/worker builds pass. AUTHZ 14/14 pass. Final E2E: 110 passed / 2 established mobile gallery skips (7.2 minutes). The 390 px queue and My Work screenshots were inspected with no horizontal overflow.

Decisions/deviations: guarded `--test` reset/migrate/seed, followed by another test reset/migrate before fixture suites; dev migrated without reset. SMTP's crash-window delivery guarantee is at-least-once. HQ TOTP setup in the new browser assertion uses the existing test helper; the real enrollment flow is covered by the auth E2E suite.

Open issues / blockers: none.

Owner inputs still needed: OQ-13 draft rubric approval; non-blocking by the Phase 13 acceptance specification.

Next prompt readiness: READY. All P13-AC-1…7 pass; no Phase 14 work has started.
