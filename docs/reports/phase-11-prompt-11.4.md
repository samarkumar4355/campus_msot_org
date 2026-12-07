# REPORT — Phase 11 · Prompt 11.4

Status: Prompt 11.4 COMPLETE. Phase 11 remains NOT PASS until the separate Prompt 11.5 final audit.

Changed files:

- Integration: `packages/integrations/src/codeforces/{index.ts,codeforces.test.ts,fixtures/live.json}`, `packages/integrations/scripts/record-codeforces.ts`, package exports/dependency/tsconfig, shared HTTP error classification, metric types/state machine and canary cancellation.
- Domain: `packages/core/src/sync/{codeforces.ts,codeforces-client.ts,codeforces.int.test.ts,index.ts,jobs.ts}`; `dal/external-accounts.ts` and its integration cleanup; worker cancellation in `jobs/worker.ts`.
- Storage: `packages/db/src/schema/metrics.ts`, `job-config.ts`, migration `0015_fixed_wendell_vaughn.sql` and generated metadata; schema allowlist and test-only provider validation setup.
- Web: `lib/codeforces-actions.ts`, `lib/onboarding-actions.ts`, `lib/profile-page.ts`, own profile page/card, student handle panel, student detail confirmation, HQ adapter health; executable authorization probes/matrix and Codeforces acceptance tests.
- Worker/browser: `apps/worker/src/index.ts`, worker integration tests; `e2e/codeforces.spec.ts`, activation/onboarding/profile journeys, serialized test-only platform cleanup and HQ jobs assertions.
- Documentation: README, this report, IMPLEMENTATION_STATUS.md and PHASE_HANDOFF.md. Inherited Phase 9–11.3 changes are retained; no commit, staging, push, deployment or non-local DB operation.

Behaviour delivered:

- Official `user.info` semicolon batches, capped by encoded URL length; invalid users isolated without losing valid users. Historic aliases are disabled to validate the exact linked handle. Rating, max rating, rank and max rank remain NULL when unreported.
- `user.rating` supplies contest count and the most recent rating delta. `user.status` pages newest-first to the saved ID; accepted problems are deduplicated by contest ID and problem index. The cursor and complete accepted-key set commit atomically with metrics, and failures preserve both. Unfinished/TESTING submissions hold the cursor behind their IDs so a later accepted verdict is counted.
- All runtime HTTP attempts, retries, canaries and link validation share a PostgreSQL advisory lock/request clock across web and worker processes, with at least two seconds between requests (2.1-second guard after the preceding response). Shared client backoff and pg-boss backoff handle errors. Cloudflare challenges map to blocked, HTTP 503 to upstream_error; UI keeps last good values.
- Singleton `sync.codeforces.batch` at `0 */12 * * *`, singleton per-account `sync.codeforces.detail`, daily `canary.codeforces` at `30 6 * * *`, all Asia/Kolkata. Canary runs the complete adapter (all three methods) against public handle MikeMirzayanov, whose small submission history fits the daily canary deadline. HQ distinguishes an unrun canary from a healthy adapter.
- Link validation has a total three-second deadline including limiter waits. An unavailable/slow provider accepts the link as pending_first_sync; a definitive missing handle is refused. Every new/replaced handle queues transactionally, old metrics are archived, unlink clears current metrics, and first onboarding completion invokes the transaction-bound hook.
- Own profile Codeforces stats/DataStateBadge with settings-derived staleness and unavailable values; student own resync capped at 3 per rolling hour; campus admin resync capped at 10 per rolling hour across targets. Both use the real action/Scope layer and audit each accepted request. Cross-campus admin resync and reads return 404.
- Worker shutdown aborts active integration I/O before draining. The hourly sweep reconciles terminal detail-job failures that bypassed the handler, retaining last good metrics.

Tests added/changed:

- Recorded contract replay for both public handles, including independent solved-key counts, unrated NULL semantics and real empty contests.
- Batching/invalid-handle isolation, URL length, pagination/cursor deduplication, timeout soft acceptance, Cloudflare/503/rate-limit/schema mappings, local limiter/retry timing.
- PostgreSQL limiter timing across independent clients, abort handling, singleton enqueue, incremental persistence, daily canary, inactive-account safety, terminal-job reconciliation and active-I/O shutdown.
- Real Server Action authorization probes across all nine actors; audited 3/hour and 10/hour limits, forged own-target rejection, another-campus 404, link/change/unlink lifecycle and onboarding hook. Browser flows cover both resync limits at desktop/390 px.

Checks run (actual results):

- G1 precheck: `pnpm test packages/integrations/src/http/client.test.ts packages/integrations/src/sync/state-machine.test.ts packages/core/src/sync/persist.int.test.ts` — 3 files / 25 tests passed before implementation.
- Initial full run exposed the new table allowlist and a duplicate matrix fixture; both repaired. The next CHECKS run passed formatting, lint, typecheck, 76 files / 925 tests and web/worker builds. Later recovery/shutdown regressions require the final run below.

| Command / gate                                                                 | Actual final result                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build`  | Exit 0; 76 files / **928 tests passed**; web and worker production builds succeeded.                                                                                                                                                                           |
| `pnpm db:reset:local && pnpm db:migrate && pnpm db:seed:dev`, then `pnpm test` | Exit 0; guarded fresh local dev schema through 0015 and all five queues, 300 DEMO students; **928/928 tests passed**.                                                                                                                                          |
| `pnpm e2e`                                                                     | Exit 0; **104 passed, 2 existing gallery skips**, desktop, 390 px and production (4.5 min). The final backend-only canary/pending-judgement refinements were subsequently covered by CHECKS/DB-CHECKS and a real compiled-worker canary; the UI was unchanged. |
| `pnpm test:authz`                                                              | Exit 0; **13/13**, with real probes for both new actions across nine actors, plus dedicated cross-campus 404/lifecycle/quota tests in the full suite.                                                                                                          |
| Live adapter recording                                                         | Exit 0; **32 recorded real API responses**, both public handles successful; both fixtures replayed by the passing contract suite.                                                                                                                              |
| Compiled-worker canary                                                         | Exit 0; real `canary.codeforces` job succeeded against all three API methods for MikeMirzayanov; health persisted healthy. SIGINT logged stopped and exited 0.                                                                                                 |
| Hygiene                                                                        | `git diff --check` passed; local secret comparison checked 164 changed/untracked files and found no environment-secret matches.                                                                                                                                |

Early failures were repaired: the table allowlist and duplicate matrix setup initially gave 2 failed / 922 passed; browser selector ambiguity gave 7 failed / 97 passed / 2 skips, and the first targeted rerun gave 4 failed / 2 passed due to SafeExternalLink's accessible-name suffix. Role-scoped input/alert selectors and exact destination-URL assertions fixed these. The final full E2E run was green. The terminal-failure regression also caught raw SQL timestamp strings; persistence now converts those dates and compares timestamps at stored precision.

Observed non-failing inherited warnings: jsdom canvas context unavailable, pg concurrent-query deprecation, and Next dev cancelled-stream/fixture-cleanup messages. The two skipped tests are pre-existing duplicate mobile gallery scenarios. No failing check was waived.

- `pnpm -F @campus-msot/db exec drizzle-kit check` — exit 0, migration metadata consistent.

Live run evidence (G4, G12):

Command: `pnpm -F @campus-msot/core exec tsx ../integrations/scripts/record-codeforces.ts`

Exit 0. Actual stdout follows verbatim. Times are UTC; the run occurred on 2026-11-28 at 01:00–01:01 IST. These are public API results, not DEMO student records. All 32 successful responses are stored in `packages/integrations/src/codeforces/fixtures/live.json`, stripped to contract fields (no names, avatars, country, author/source data or credentials).

```jsonl
{"handle":"tourist","result":{"ok":true,"data":{"rating":3408,"maxRating":4009,"rankTitle":"legendary grandmaster","maxRankTitle":"tourist","contestsCount":311,"lastContestDelta":26,"solvedTotal":3060},"availability":{"rating":"ok","maxRating":"ok","rankTitle":"ok","maxRankTitle":"ok","lastContestDelta":"ok","stars":"not_available","solvedTotal":"ok","solvedEasy":"not_available","solvedMedium":"not_available","solvedHard":"not_available","contestsCount":"ok","globalRank":"not_available","streakCurrent":"not_available","streakMax":"not_available"},"fetchedAt":"2026-11-27T19:31:04.760Z"},"recordedRequests":30}
{"handle":"MikeMirzayanov","result":{"ok":true,"data":{"contestsCount":0,"solvedTotal":48},"availability":{"rating":"not_available","maxRating":"not_available","rankTitle":"not_available","maxRankTitle":"not_available","lastContestDelta":"not_available","stars":"not_available","solvedTotal":"ok","solvedEasy":"not_available","solvedMedium":"not_available","solvedHard":"not_available","contestsCount":"ok","globalRank":"not_available","streakCurrent":"not_available","streakMax":"not_available"},"fetchedAt":"2026-11-27T19:31:08.588Z"},"recordedRequests":32}
{"startedAt":"2026-11-27T19:30:06.148Z","finishedAt":"2026-11-27T19:31:08.589Z","succeeded":true,"recordedRequests":32}
```

Final compiled-worker canary outcome (real queued job, not a mocked transport):

```json
{
  "jobId": "fc000b5d-c5d3-4a21-b71c-7fb984284f76",
  "platform": "codeforces",
  "degraded": false,
  "lastCanaryAt": "2026-11-27T20:23:04.073Z",
  "lastCanaryOkAt": "2026-11-27T20:23:04.073Z",
  "failureReason": null
}
```

Observed persisted schedules after the final worker registration:

```jsonl
{"name":"sync.codeforces.batch","cron":"0 */12 * * *","timezone":"Asia/Kolkata"}
{"name":"canary.codeforces","cron":"30 6 * * *","timezone":"Asia/Kolkata"}
{"name":"sync.stale_sweep","cron":"5 * * * *","timezone":"Asia/Kolkata"}
```

The temporary local probe enqueued `{ kind: "canary" }` through `transactionQueue`, polled `adapter_health`, and checked the worker's schedules. It refused non-local databases. The compiled worker command was `node --env-file-if-exists=.env apps/worker/dist/index.js`; shutdown recorded `worker.stopped` at 2026-11-27T20:23:15.488Z and returned exit 0.

Decisions/deviations (with reason):

- Export path is `@campus-msot/integrations/codeforces`, following this repository's existing `src` package layout.
- Expanded current/history metrics with maxRankTitle and lastContestDelta, and added a per-account accepted-key cursor plus the global provider clock. This preserves incremental solved counts and previously absent required fields.
- Reused the repository's Zod 4.6.7 ([MIT, maintained upstream](https://github.com/colinhacks/zod)) in integrations for defensive response parsing; no new validation stack or HTTP dependency. Zod discards unneeded provider fields; the existing client caps response size and refuses redirects.
- Integration tests explicitly mock only link-time validation for synthetic DEMO handles. Worker/adapter logic runs against recorded contracts or test transports; browser link validation and the separately recorded adapter probe use the live provider. No fixture is presented as live student data.
- The admin browser test holds a future singleton job so repeated clicks verify queue deduplication and auditing independently of provider availability. The separate live run proves provider behavior.
- The three-second soft policy also accepts transient provider errors so a provider outage cannot block optional profile linking; only definitive not_found rejects the link.
- Read the local Next 16 use-server guide before web edits. Official method/rate-limit contracts: [API introduction](https://codeforces.com/apiHelp), [user.info / user.rating / user.status](https://codeforces.com/apiHelp/methods).
- XERJ local lookup was unavailable at localhost:9200; targeted file reads were used. No repository indexing, external field report or telemetry submission was performed.

Migration/recovery:

- Migration 0015 is additive: two tables and max-rank/delta columns on current/history metrics. Existing rows and metrics are retained.
- Apply with `pnpm db:migrate`; the migrator also creates the three Codeforces queues with owner privileges. Runtime remains DML-only.
- On application rollback, stop/drain Codeforces jobs and retain the additive schema/cursors/history; deploy the prior code without deleting data. A failed migration is transactional and can be retried after its cause is fixed. Disposable local schema recovery uses only guarded `pnpm db:reset:local` (or `--test`), then migrate/seed.

Open issues / blockers: none blocking Prompt 11.4. Prompt 11.5 has not been executed; Phase 11 is not marked PASS.

Owner inputs still needed: none for Prompt 11.4. Production services/credentials are outside this prompt.

Next prompt readiness: READY for Prompt 11.5, with a successful real API run and passing recorded contract tests. Prompt 11.5 has not been executed.
