# REPORT — Phase 13 · Prompt 13.4

Date: 2026-11-29 (Asia/Kolkata). Branch `main`, base `3b89bf0`. No commits, push, deployment, new dependency or non-local database operation.

Changed files: notification schema/migration 0020 and queue registration; core verification registry/adapters, notifications, worker delivery, work-review notification integration, CSV definition and mentor rubric setting; admin/HQ queue routes and shared review form; member bell/notifications; admin/HQ student tabs; authorization rows/probes, integration tests and extended browser journey. Existing Phase 13.2/13.3 changes are retained.

Behaviour delivered: oldest-first scoped queues with all requested filters; six registered kinds; safe proof links, prior decisions and other submissions; project rating/live-link/real-user controls, certificate check, hackathon confirmation; required rejection reason and optional private note; owner review denied in UI, policy and database. Decisions, notification rows and ID-only email jobs commit atomically. Recipient-only reads and audited mark-read action. Email delivery uses the compiled worker and Mailpit locally. CSV shares the queue ListDefinition and excludes private notes. Student Work/Achievements/Certificates tabs are present in both consoles.

Tests added/changed: queue filters and campus isolation; review/notification/audit rollback; recipient isolation; correction outcomes/history; failed-mail retry and repeat-delivery suppression; actual student review projection checked against AUTHZ forbiddenKeys; desktop/mobile browser submit/reject/resubmit/verify/corrections/notification/mail/CSV/owner/cross-campus paths, certificate and hackathon controls, and HQ selector/tabs.

Checks run (actual results): CHECKS pass: 88 files / 1,058 tests; format/lint/types and web/worker builds pass. DB-CHECKS and no-schema-drift check pass. AUTHZ 14/14 pass. Final E2E: 110 passed / 2 established mobile gallery skips (7.2 minutes); the Phase 13 desktop and 390 px journeys both pass.

Decisions/deviations: notification adds `event_key` for deduplication and `email_sent_at` for repeat-delivery suppression. SMTP remains at-least-once across a process crash between acceptance and database commit. A review does not run a scoring recompute or impact preview: both belong to Phase 16. Manual platform statistics remain Phase 14. The review panel is selected with `item` and `itemKind` query parameters on the queue route. Global admin/HQ loading boundaries were moved to existing feature segments so queue 404 checks finish before streaming a 200 response; other feature skeletons remain available. HQ's existing campus selector supplies the default filter and clears stale queue target/filter parameters on a campus change.

Recovery: migrate as the database owner before starting the new consumers; runtime remains DML-only. Application rollback retains additive tables, notifications and review history. Do not drop populated tables or rewrite applied migrations. Use a reviewed forward repair if required. Guarded DB-CHECKS use `--test`; the dev database was migrated without reset to preserve the approved GitHub OAuth data.

Open issues / blockers: none.

Owner inputs still needed: OQ-13 rubric approval is non-blocking. The configured default is labelled “Draft rubric, pending HQ approval”.

Next prompt readiness: READY. Prompt 13.5 completed the final audit and recorded the Phase 14/16 contracts.
