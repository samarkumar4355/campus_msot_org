# Local performance checks

`pnpm perf --label=current` builds the production web app, resets **only the guarded local
`_dev` database**, seeds 1,000 DEMO students, then 10,000 for CSV, authenticates fixture users,
and runs the real private pages and export handler. Run it separately from browser/DB suites.
The `finally` cleanup restores the normal 300-student DEMO seed and bootstrap configuration.
No provider sync results are claimed: the ranking measurements use synthetic metrics explicitly
marked `manual` in this disposable fixture.

Requires [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) installed natively
(`brew install k6`), native Mailpit, and the root `.env` pointing at the Supabase **dev** project
(listed in `DB_RESET_ALLOWED_PROJECTS`, ADR-0009). The runtime and owner URLs must point to the
same disposable `_dev` database. Cookies exist only in a mode-0600 temporary file read by k6 and
removed at completion; k6 gets no database URLs or secrets. No cookies or credential hashes enter
result artifacts.

The harness uses the standalone production launcher, bound to 127.0.0.1, with explicit DEMO
mail/GitHub settings and a release tag. A temporary loopback HTTP collector receives any Sentry
envelopes and is closed during cleanup; synthetic load never uses the owner's Sentry DSN. This
collector is a local performance fixture, not evidence of live Sentry delivery. Production
environment validation remains enabled, and a launcher exit ends the readiness wait early.

k6 was previously run from its Docker image; it now runs as the installed binary (Docker was
removed, ADR-0009) and its version is recorded in `results.json`. k6 is actively maintained and
[AGPL-3.0 licensed](https://github.com/grafana/k6/blob/master/LICENSE.md). `@types/k6` 2.4.1 is a
maintained MIT-licensed development-only dependency for strict script typechecking. Usage
reporting is explicitly disabled; these scripts use no cloud service.

Leaderboard and directory use k6's
[constant arrival rate executor](https://grafana.com/docs/k6/latest/using-k6/scenarios/executors/constant-arrival-rate/)
at 50 requests/second for 60 seconds, with no dropped iterations allowed. HQ's global ranking
queries all 1,000 active students. Directory uses an authenticated member search. CSV makes five
complete 10,000-row downloads, each under 10 seconds, and checks the row count. All workloads
require successful authenticated responses, expected content and private response headers.

`completed_response_ms` measures the full response, including the network hop to the app and
body transfer. Database queries now cross the network to Supabase, so results are not comparable
with the earlier local-container numbers. Its leaderboard p95 must be below 300 ms: this is stricter than measuring only
time to first byte for a streaming server response. Warmups (five complete requests per workload)
are excluded. Results are warm steady-state measurements on the local machine, not a production
capacity guarantee.

Results, stdout and `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` plans for the actual scoped DAL SQL
are written to `test-results/performance/<label>/`. Playwright clears `test-results`, so archive
selected sanitized JSON under `docs/reports/performance/` before running browser suites.
The JSON summary's threshold booleans indicate **failure** (`false` means no threshold failed);
the runner also requires k6's exit status to be zero.

For the 10,000-row export, the runner also compares three plans before and after a candidate
partial `(roll_no, id)` roster index in an owner transaction. It always rolls that transaction
back, writes `index-experiment.json`, and performs HTTP measurements with the committed schema.
A permanent index needs evidence from these plans and a reviewed migration; the experiment
does not silently change the application schema.

Slow-query logging (200 ms) is configured per Supabase project in the dashboard if needed.
Bind-parameter logging and error-detail/statement logging are suppressed to avoid recording
student values or credential material. Use parameterized application SQL throughout.
