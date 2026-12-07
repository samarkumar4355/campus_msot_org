# REPORT — Phase 13 · Prompt 13.2

Date: 2026-11-29 (Asia/Kolkata). Branch `main`, base `3b89bf0`. Prompt 13.1 was verified READY in this session. The implementation remains uncommitted. No push, deployment, non-local database operation or new dependency.

## Changed files

- `packages/db/src/schema/work.ts`, schema barrel, migration `0019_tiresome_onslaught.sql`, its generated snapshot/journal, and the schema inventory test.
- `packages/core/src/work/{state,input,store,actions,index}.ts`, package export `@campus-msot/core/work`, and the authorization field registry.
- Work unit/integration/concurrency tests; executable work probes and coverage rows in the existing authorization matrix.
- This report, `IMPLEMENTATION_STATUS.md` and `PHASE_HANDOFF.md`.

## Behaviour delivered

All eight §9.6 tables exist: `work_item`, `project`, `achievement`, `certificate`, `hackathon_entry`, `oss_evidence`, `oss_program`, `work_review`. Constraints enforce required HTTPS project live links, required certificate verification links, project description/tag limits, allowed categories/levels/results, and both requested work-item indexes. Application validation applies `safeHttpsUrlSchema` to all evidence links; repository links remain optional.

The reviewer trigger compares `work_review.reviewer_user_id` with the owning `student.user_id`, including direct SQL writes. It also rejects reviews of a stale version or an unavailable/non-submitted item. Subtype guards reject mismatched kinds. The database derives campus from the student; a student-transfer trigger keeps the denormalized queue campus current.

Seven public actions use `action()`, strict Zod inputs, branded scopes, policy checks, transactional writes and `work.*` audits:

| Export                        | Audit                     | Input                                                                              |
| ----------------------------- | ------------------------- | ---------------------------------------------------------------------------------- |
| `createWorkDraftAction`       | `work.create`             | `WorkContent`: kind, title and typed details                                       |
| `submitWorkAction`            | `work.submit`             | `{ id, version }`                                                                  |
| `withdrawWorkAction`          | `work.withdraw`           | `{ id, version }`                                                                  |
| `editWorkAction`              | `work.edit`               | `{ id, version, content }`                                                         |
| `deleteWorkAction`            | `work.delete`             | `{ id, version }`                                                                  |
| `requestWorkCorrectionAction` | `work.request_correction` | `{ id, version, content? }`; omitted content copies the original                   |
| `reviewWorkAction`            | `work.review`             | Target version, verified/rejected decision, reason/note and kind-specific controls |

Mutations return identity, campus, status, version and deletion metadata, never private notes. Each mutation locks the student before the work item. This serializes count checks, reviews, corrections and transfers. Limits are 20 projects, 50 achievements and 50 certificates. A correction and its current verified original count as one logical item; deleted/archived rows do not consume slots. Edits increment the version; reviews record the submitted version and reject stale requests. Audit failure rolls back the domain write.

Corrections create a separate `correction_pending` row linked by `supersedes_id`. The original stays verified. Approval archives the original with `archived_at` and verifies the replacement in one transaction; rejection leaves the original unchanged. Rejected corrections can be edited back to pending. Only one non-deleted/non-archived correction per original is permitted. Delete that correction or edit/resubmit it before requesting another. Verified records cannot be edited or deleted directly.

`getWorkItem(scope, id, db?, overrides?)` is the projected reader. Deleted/archived and out-of-scope items return 404. Members can read only verified peer work; self/admin/HQ can read the applicable non-verified work. Registry projection requires verified status for member work fields. Review reasons and mentor ratings are visible to the owner; private notes and reviewer identity are omitted from self projections. Member responses omit reviews entirely. An admin reading their own student item receives the self projection.

## Tests added/changed

82 new tests across three files:

- 35 state/event combinations, covering every legal and illegal transition, plus 35 terminal-state cases covering both deletion and archival.
- Field-registry completeness/privacy and strict input/URL/field-limit validation.
- Nine rolled-back integration cases cover all six subtypes, SQL constraints, optional repository links, full lifecycle, correction approval/rejection/resubmission, self-review denial in application and trigger, cross-campus/peer denial, limits, campus transfers, kind-specific review validation and audit rollback.
- A committed disposable-test fixture races two cap-limited creates, two reviews and two correction requests. Each race permits exactly one success; fixture rows are removed in `finally`.

The matrix executes all seven actions for all nine actors. Its private-note forbidden-key declarations accompany explicit persisted projection tests. The schema inventory now permits exactly the eight new tables; notifications and other later-phase tables remain absent.

## Checks run (actual results)

- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build`: exit 0; web and worker builds pass.
- Guarded `pnpm db:reset:local --test`, `pnpm db:migrate --test`, `pnpm db:seed:dev --test`: exit 0. Seed created 300 DEMO students, 300 profiles and 300 enrolments.
- Repeated guarded test reset/migration before `pnpm test`, because integration fixtures require an empty application dataset. Final output:

```text
Test Files  85 passed (85)
     Tests  1048 passed (1048)
  Duration  93.11s
```

- `pnpm test:authz`: exit 0; **13/13 passed**, 16.09 seconds, including the new executable work probes.
- `pnpm db:migrate` against the local development database: exit 0; all eight work tables confirmed; the real GitHub ownership verification remains present.
- Whitespace and changed JSON parsing checks pass.
- E2E was not rerun: this prompt adds no UI flow, route or web action binding. The My Work E2E gates belong to 13.3.

Earlier targeted runs caught two test-fixture mistakes (an overlong campus slug and a transfer without ending enrolment) and a union type in the matrix probe; these were fixed. The first full suite then had 1,047 passes and one failure because the schema-inventory assertion still expected Phase 12 tables. Updating that scope assertion resolved it. No failing run is counted as passing. Existing jsdom canvas and PostgreSQL client deprecation warnings remain non-failing.

## Decisions/deviations and recovery

- Use the existing `src` package layout and `@campus-msot/core/work` export.
- `archived_at` distinguishes a replaced verified item from student deletion. `certificate_checked` retains the review control for the later queue UI. No new dependency.
- DB-CHECKS uses the supported local `--test` target to preserve real owner OAuth data in development. Seed validation and fixture-based integration execution use separate guarded resets of that disposable test database.
- Migration 0019 is additive and needs no data backfill. Apply migrations with the owner connection before deploying code that uses the work services. For application rollback, retain the eight tables, reviews, correction history and triggers. Do not drop populated work tables or edit an applied migration. Use a reviewed forward migration for schema repair; the previous application can run with these additive objects present.
- Notifications/email dispatch, queue UI and rubric settings are 13.4; My Work UI is 13.3; readiness recomputation/impact preview is Phase 16. None is implemented here.

## Open issues / owner inputs / gate

No blocking owner input for 13.2. OQ-13 remains for the later review UI, which must label the default rubric as a draft pending HQ approval. Phase 13 as a whole remains incomplete until its remaining prompts and final audit pass.

**Next prompt readiness: READY for 13.3.** All transition and constraint tests pass. No Phase 13.3 implementation was started.
