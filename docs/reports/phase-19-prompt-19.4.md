# REPORT — Phase 19 · Prompt 19.4

Date: 2026-12-03 (Asia/Kolkata). Branch: `phase-15-progress`. Base: `69cdcb7`.

Status: **PASS — P19-AC-1…6 met. Phase 20 is READY for its fresh-chat kickoff and prerequisite verification.**

## Changed files and behavior

The complete worktree diff was inspected, including untracked Phase 19 files. It adds event, club, membership and landing-card schemas, migrations 0034–0035, domain actions and queries, public/member/admin/HQ pages, navigation, public sitemap entries, scoped event CSV exports, authorization probes, DEMO clubs and tests. The two existing Phase 18 trace-test changes and its status documentation predate this audit and are preserved.

The audit repaired an HQ club move that retained memberships from the former campus. A populated club now rejects a campus move without deleting memberships. Join and leave lock the club row, serializing membership changes with updates. An empty club can still move. The regression failed before the repair because the move resolved successfully; the repaired event/club integration run passed 2 files / 15 tests.

Additional coverage explicitly denies student event updates and deletes, verifies the event remains unchanged, checks public HTML for synthetic student names/emails/roll numbers and a nonconsenting speaker name, checks the members-only event 404 body, and edits an existing landing card through HQ before checking its saved description anonymously.

## Acceptance evidence

| Criterion | Evidence                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P19-AC-1  | `packages/db/src/schema/{events,clubs,landing}.ts`; migrations 0034–0035; schema constraint and idempotent DEMO seed tests. Snapshot comparison confirms only the four new tables and the event-to-club FK were added.                                                                                                                                                                                              |
| P19-AC-2  | `packages/core/src/events/index.ts` uses scoped actions, grant-fixed campus ownership, HQ global/any-campus management and `event.*` audits. `events/member.ts` selects own-campus plus global events with upcoming/ongoing events first. Integration tests cover CRUD, global/cross-campus tampering and student mutation denial.                                                                                  |
| P19-AC-3  | `events/public.ts` filters public visibility in SQL and uses an allowlist projector that removes ownership, audit and student internals and gates speaker name by consent. Both public routes and the sitemap use this query. Event browser tests check anonymous listing/detail, IST/local times, consent, members-only 404, sitemap isolation, student-data absence, accessibility and mobile overflow.           |
| P19-AC-4  | `clubs/index.ts` scopes CRUD and lead selection, membership actions and club details to campus. Tests cover join/leave, lead synchronization, anonymous/other-campus member-list denial, cross-campus CRUD denial and populated-club move rejection. The browser journey covers all four seeded DEMO club names and membership updates.                                                                             |
| P19-AC-5  | `landing/input.ts` validates same-origin internal paths or HTTPS, rejects protocol-relative/backslash/script links and requires HTTPS image URLs. HQ actions audit `settings.update`; public selection includes only active cards in order. Integration tests exercise create/update/reorder/delete and non-HQ denial; the browser journey creates active/inactive cards, edits a card and checks public rendering. |
| P19-AC-6  | CHECKS and DB-CHECKS passed with 115 files / 1,218 tests and both builds; AUTHZ passed 15/15; E2E passed 142 with two established skips.                                                                                                                                                                                                                                                                            |

## Checks run

- `docker compose up -d`: local Postgres and Mailpit running.
- `pnpm db:reset:local && pnpm db:migrate && pnpm db:seed:dev`: guarded disposable local development database reset, migrations applied and DEMO seed completed, including 12 clubs.
- Initial full test run: 114 files passed / 1 failed, 1,217 tests passed / 1 failed. The sole failure was the new populated-club move regression loaded before its repair; the focused rerun passed.
- Initial format check identified one test-file formatting issue; fixed with targeted Prettier.
- `pnpm db:seed:prod-bootstrap`: inserted settings defaults and an active scoring configuration for browser tests; no users or students created.
- CHECKS (`pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build`): passed formatting, lint, strict typecheck, **115 files / 1,218 tests**, and web/worker builds. This full test rerun also closes DB-CHECKS after the repair.
- AUTHZ (`pnpm test:authz`): **15/15 passed**, including route/action matrix coverage, nine actor fixtures and public forbidden-key checks.
- E2E (`CI=1 pnpm e2e`): **142 passed, two established skips, 10.3 minutes**, across desktop, 390 px mobile and production. There were no failing or flaky tests; both Phase 19 journeys passed on both viewports. The two established mobile gallery skips avoid repeating the all-width screenshot and desktop keyboard tests; Phase 19 browser journeys are not skipped.
- Production HTTP probes on port 3200: `/events` and `/sitemap.xml` returned 200 with their expected content, a nonexistent event returned 404, and anonymous `/app/events` and `/app/clubs/[slug]` returned 307 redirects to login.
- Snapshot comparison: 0034 adds only `event`; 0035 adds only `club`, `club_membership`, `landing_card` and the event-to-club FK. No existing table was removed.
- Scoped source scan found no TODO/FIXME or deferred carousel/feed/practice-widget implementation. No deferred practice route or package changed. Shared route/navigation changes retain the placeholder and reserved redirects.
- Common private-key, AWS, GitHub-token and OpenAI-token marker scan found no matches in the 79 then-changed/untracked files. An exact-value scan checked seven secret variables against all 80 changed/untracked files after this report was added and found no matches; `.env` remains ignored. No secret values are included in this report.

## Decisions, recovery and owner inputs

**OQ-28 remains open for HQ's formal speaker-consent policy.** The safe default is implemented: `speaker_consent = false`; names appear publicly only with explicit consent. No speaker-photo upload or separate practice consent feature was added.

Migrations 0034–0035 are additive. On application rollback retain event, club, membership, landing-card and audit rows; use a reviewed forward migration for corrections. No dependency was added; package changes only expose the new domain modules. No Interview Practice product, promo carousel, what's-new feed, blog, ingestion adapter, later-phase feature, commit, push, deployment or non-local database operation was performed.

Open issues / blockers: no Phase 19 defects or blockers remain. OQ-28 remains an owner input, with the required safe default enforced.

Next prompt readiness: **READY — Phase 20 Prompt 20.1 in a fresh chat.** Status and handoff record the PASS, evidence, interfaces, local setup and migration recovery. No commit was created.
