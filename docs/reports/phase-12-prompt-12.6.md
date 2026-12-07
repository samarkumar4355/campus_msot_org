# REPORT — Phase 12 · Prompt 12.6

Date: 2026-11-28 (Asia/Kolkata). **Phase 12: PASS.**

## Changed files

- GitHub transport, OAuth exchange, PR/contribution discovery, live recorder and real contract fixtures in `packages/integrations/src/github` and `packages/integrations/scripts/record-github.ts`.
- Ownership/state lifecycle in `packages/core/src/github`; transactional sync and worker jobs in `packages/core/src/sync/github.ts`; classifier, metrics, scoped readers, actions and ListDefinitions in `packages/core/src/oss`.
- Additive migrations 0016–0018, their Drizzle metadata, `schema/github.ts`, verified-ID uniqueness and queue registration in `packages/db`.
- OAuth controls in onboarding and Edit Profile, the callback, student/admin/HQ OSS routes, HQ policy settings, responsive chart/tables/admin forms, navigation, student detail tab and Phase 8 CSV definitions.
- Unit/integration/AUTHZ/E2E coverage, local audit scripts, README, `.env.example`, this report, status and handoff.
- Shared Button rendering now has a client component with a separate styles helper: required to use its interactive renderer safely from the new server-rendered forms. Existing imports remain compatible.

Inherited uncommitted Phases 9–11 work is retained. No commit, push, deployment or non-local database operation was performed.

## Behaviour delivered and acceptance evidence

| Criterion | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P12-AC-1  | Zero-scope OAuth with random single-use, expiring, session/student-bound state and PKCE; server code exchange and authenticated `/user`; numeric ID/login/verification timestamp only; mismatch correction, conflict flag, unlink and audits. Owner completed real OAuth for `rishav-raj-genx` at `2026-11-28T03:01:24.898Z`. DB inspection found zero provider/access/refresh/ID tokens.                                               |
| P12-AC-2  | GraphQL primary, REST issue-search fallback with PR/repository hydration, 100/page, recursive disjoint date splitting above 1,000, cursor guards, one-day incremental overlap, shared PostgreSQL provider clock and token bucket. GitHub App or server token auth; retry/error mapping; singleton student jobs, due sweeps, verification/handle/manual triggers and canary. Unique GitHub PR IDs and contribution tables are persisted. |
| P12-AC-3  | Default policy has empty denylist and both optional toggles off. Tests cover rules 1–9, each exclusion, AC-OSS-03, four separate counts, repositories/organisations, immutable numeric identity and admin overrides. HQ activation writes a new policy version, audits and enqueues reclassification.                                                                                                                                   |
| P12-AC-4  | Own summary; merged-default cohort leaderboard with stable competition ranks, filters and pinned own row; own-only student detail, public links, grouped counts and Recharts activity; campus/HQ views, reason-required overrides, student-visible reasons, student detail tab and two scoped CSV definitions. Desktop and 390 px complete acceptance traces pass.                                                                      |
| P12-AC-5  | Both approved accounts synced through the real API and worker, including incremental runs without duplicate PRs. Real response fixtures are saved in the working tree; no response is manufactured as live evidence. See linked JSON evidence below.                                                                                                                                                                                    |
| P12-AC-6  | DB-CHECKS and CHECKS exit 0; 82 files / 966 tests; AUTHZ 13/13; broad E2E 108 passed / two existing gallery skips. Final compiled incremental worker and canary succeeded, followed by graceful shutdown.                                                                                                                                                                                                                               |

### Actual live results

[Worker and incremental evidence](phase-12-live-sync.json) records job IDs, timestamps and DB counts, including the initial full worker job with `incremental: false`.
[Real browser evidence](phase-12-live-browser.json) checks the 390 px view against the DB: Total 51, Open 14, Merged 24, Closed-not-merged 13, 20 repositories and 4 organisations, with merged default/cohort/pinned row/detail.
[Compiled worker and canary evidence](phase-12-live-final-worker.json) records a successful incremental job and healthy live GitHub canary.
[Real GraphQL fixtures](../../packages/integrations/src/github/fixtures/live.json) contain only queried public PR metadata, approved public identities and contribution counts.

| Approved login    | Stored PRs | Distinct PR IDs after incremental run | Contributions, rolling 365 days | Restricted contributions (separate) | Ownership                                 |
| ----------------- | ---------: | ------------------------------------: | ------------------------------: | ----------------------------------: | ----------------------------------------- |
| rishav-raj-genx   |         53 |                                    53 |                             874 |                                   0 | Owner verified through real browser OAuth |
| Divyanshgupta2580 |         24 |                                    24 |                             681 |                                 192 | Not verified; no claim of ownership       |

The verified account has 51 qualifying PRs and 24 `merged_external_verified`. The unverified account has zero qualifying/readiness-eligible PRs, despite its successful public sync. Restricted contributions never become PR records. These observations are dated; the provider can change later.

The owner used a clearly labelled DEMO local student. Its local sign-in credentials are only in ignored `.env` under `DEMO_GITHUB_LIVE_EMAIL` and `DEMO_GITHUB_LIVE_PASSWORD`. Real GitHub authorization was performed by the owner, not replaced by the sync token or a database flag. The local Mailpit activation inbox is separate from external email delivery; the DEMO login does not require an activation link.

## Tests added/changed

- Mock OAuth HTTP exchange rejects inherited scopes and bounds failures; DB tests cover hashed state, expiry, session binding, replay, mismatch, conflict, unlink and auditing.
- Real fixture contracts; simulated 2,500-result splitting and 100-item pages; incremental overlap; duplicate pages; proper PR-ID hydration for REST; 404/403/429/503 mapping and Retry-After.
- PostgreSQL duplicate upserts, failure preservation, stale/inactive completion protection, policy reclassification, verified-only eligibility and token-free storage. A shared-clock test uses independent DB clients and verifies 2.2 seconds plus secondary-limit backoff.
- Generated AUTHZ matrix includes all new actions/routes. Separate scope tests reject another cohort, peer full detail, student disqualification, cross-campus overrides and student PR export. Browser tests exercise both CSV endpoints, anonymous denial, cross-campus export refusal and actual UI mutations.
- Desktop and 390 px E2E: distinct counts/repos/orgs, merged default, cohort badge, pin, detail/chart/safe links, admin disqualification, student-visible reason and HQ-triggered worker reclassification. Axe and horizontal-overflow checks included. Policy and DEMO fixtures are cleaned/restored.

## Checks run (actual results)

- Guarded local `pnpm db:reset:local`, `pnpm db:migrate`, `pnpm db:seed:dev`: exit 0. Seven new tables; migrations 0016–0018 applied. The owner verification was recorded after this reset and is retained.
- `pnpm test`: **82 files / 966 tests passed** after implementation and fixes.
- `pnpm test:authz`: **13/13 passed**, with new Phase 12 matrix entries. The same matrix also passes with all GitHub credential variables blank, using the injected mock configuration; no real secrets are needed in CI.
- Targeted `pnpm e2e e2e/open-source.spec.ts`: **2/2 passed**, desktop and 390 px, 40.6 s.
- Frozen-lockfile verification passed supply-chain policy checks. Recharts is pinned to 3.11.1; the release-age policy has no new exception.
- Final combined CHECKS: exit 0 (82 files / 966 tests; format/lint/typecheck/web and worker builds). Broad `pnpm e2e`: **108 passed / 2 existing gallery skips**, exit 0, 6.3 minutes. The skips are the duplicate mobile responsive-width sweep and desktop-only keyboard path; no Phase 12 test is skipped. Both real Codeforces traces pass, re-verifying Phase 11 alongside Phase 12.

Initial test runs found and repaired a server/client Button boundary, new navigation expectations, a forbidden web-to-DB import, link target sizes, and the mobile override form's placement inside a horizontally scrolling table. Mock transports and JSX were also corrected to satisfy existing strict lint rules. Broad regression tests were updated to address the GitHub textbox explicitly and expect the new third student-record tab. Metric writes are serialized per student with consistent student → account/PR locking, and authorization is rechecked under the student lock before a disqualification write. The initial broad run had 102 passes, six failures from the ambiguous GitHub selectors and old two-tab expectation, and two existing skips; after repair the entire broad suite was rerun successfully. No failed check is treated as passing.

## Decisions/deviations

1. A minimal custom ownership flow uses the existing Better Auth session. Provider account linking was not used because the required design returns only identity and must never write OAuth tokens into Better Auth's token columns. State/PKCE and response-scope validation follow [GitHub's OAuth flow](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps).
2. The current GraphQL query uses `ISSUE_ADVANCED` and `PullRequest.fullDatabaseId` in place of the plan's older `ISSUE` / `databaseId`. These are verified against the [current search schema](https://docs.github.com/en/graphql/reference/search), [PullRequest schema](https://docs.github.com/en/graphql/reference/pulls) and both real responses. Numeric IDs are stored as decimal text without unsafe integer coercion. Repository, owner and user IDs use their current `databaseId` fields.
3. The rate limiter conservatively serializes all sync requests, including contribution/identity calls, at 2.2 seconds across workers. Search therefore stays below 30/minute. This is safer but can take longer than the plan's search-only estimate for 1,000 accounts. No 1,000-account throughput claim is made. A real incremental search query measured `rateLimit.cost = 1` during this audit. Secondary-limit backoff is shared; provider Retry-After is retained in sync state. See [GitHub rate limits](https://docs.github.com/en/graphql/overview/rate-limits-and-query-limits-for-the-graphql-api).
4. Recharts 3.11.1 supplies the required responsive, accessible 12-month chart and tooltip; a table alternative is available. It is maintained, MIT licensed, and published 2026-11-23. Its MIT `react-is` peer is pinned to 19.3.1 to match React, as the [upstream installation instructions](https://github.com/recharts/recharts#installation) require. No telemetry, hosted chart service or extra install-script permission was added.
5. Students see cohort summaries and only their own full PR detail, following the plan's role matrix. Admins remain campus scoped; HQ reads all campuses. Unlink removes verification while retaining the required profile link. Readiness scoring and directory work remain deferred.
6. On small screens admin override forms are stacked outside the horizontally scrollable read table. Desktop forms stay in the table. Form controls use mobile-safe text size and public links have adequate target height.

## GitHub credential setup per environment

Create separate OAuth Apps and server credentials for local, staging and production. Do not reuse a production credential in local fixtures or a CI log.

| Environment                   | App base URL                        | OAuth callback                                              |
| ----------------------------- | ----------------------------------- | ----------------------------------------------------------- |
| Local owner verification      | `http://localhost:3000`             | `http://localhost:3000/api/v1/integrations/github/callback` |
| Local automated mock UI tests | `http://localhost:3100`             | Not used for a live GitHub authorization                    |
| Staging                       | The owner's HTTPS staging origin    | `<staging-origin>/api/v1/integrations/github/callback`      |
| Production                    | The owner's HTTPS production origin | `<production-origin>/api/v1/integrations/github/callback`   |

1. GitHub Settings → Developer settings → OAuth Apps → New OAuth App. Enter a public application name, the environment homepage and exact callback above. Register and generate a client secret. Put `GITHUB_OAUTH_CLIENT_ID` and `GITHUB_OAUTH_CLIENT_SECRET` only in that environment's local `.env` or deployment secret store. Set `APP_BASE_URL` to the matching origin. Use a dedicated ownership App with no prior broader grants; this callback refuses any non-empty returned scope. [Official setup](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app).
2. For the tested server-token path: Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token. Choose the intended resource owner and an expiry, use Public repositories access, and grant no write, private-repository, email or unnecessary account permissions. Public read access is sufficient for this implementation's public queries. Put the token only in `GITHUB_SYNC_TOKEN`. Rotate it before expiry. [Official token setup](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens).
3. Alternative GitHub App path: Developer settings → GitHub Apps → New GitHub App. Disable unused webhooks; use read-only public metadata access, generate a private key, and install the App on the intended account. Store `GITHUB_APP_ID`, PEM `GITHUB_APP_PRIVATE_KEY` (quoted multiline or escaped newlines), and `GITHUB_APP_INSTALLATION_ID`. Leave `GITHUB_SYNC_TOKEN` unset when selecting this path. Installation JWT/tokens exist only in worker memory. This alternate authentication path has code support but was not the live credential path in this audit; validate its public query coverage in each environment before using it. [Official App setup](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app).
4. Run migrations before the worker. Restart web/worker after changing credentials. Verify the variables by name/presence only, then perform a real no-scope browser verification and a public sync. Never paste values into status reports, source, fixtures or chat. Configure any deployment ingress to omit OAuth callback query parameters from request logs; local Next logging already omits that callback.

Local presence was verified for `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`, `GITHUB_SYNC_TOKEN`. The three App variables are not required when the sync token is selected. Staging/production setup is documented here; no deployment was performed or claimed.

To repeat local evidence from the repository root with a running migrated worker:

```sh
pnpm -F @campus-msot/core exec tsx --env-file="$PWD/.env" "$PWD/packages/integrations/scripts/record-github.ts"
pnpm -F @campus-msot/core exec tsx --env-file="$PWD/.env" "$PWD/packages/core/scripts/audit-github-live.ts"
```

The browser audit helper targets only the labelled local DEMO owner student and requires the real OAuth identity to exist first. It never substitutes for owner authorization.

## Migration recovery and scope

0016 adds GitHub/state/OSS tables; 0017 adds count/verified-identity constraints and indexes; 0018 supplies descending count indexes, update triggers and the exact default active policy. These are additive to Phases 9–11. On an application rollback stop/drain the affected queues and retain the new tables and raw PR/policy data; roll forward with a reviewed corrective migration. Do not drop user data. Only a disposable local DB can use the guarded reset script.

Phase 16 consumes `oss_metrics_current.merged_external_verified` and `github_activity_current.contributions_365d`, with their timestamps and sync state. Missing rows mean unavailable, not zero. No readiness formula, score normalization, directory route, Interview Practice module or unofficial coding adapter was added.

## Final hygiene, owner inputs and next prompt readiness

The final source/DB audit found zero stored GitHub access/refresh/ID tokens, zero private repository rows, one active OSS policy and all 39 expected public tables. Secret scanning of changed files, real fixtures and local runtime logs found no configured secret values or provider-token patterns. Changed JSON parses, `.env` is ignored, and `git diff --check` passes. No Phase 12 implementation TODO/FIXME/HACK remains. No readiness scoring or directory work was added.

The final compiled worker completed incremental job `92c9a05e-e064-4c6a-8780-a5e42bfb2332` (16 updated PRs, 53 distinct stored PRs) and live canary `118bce80-7cbd-47dc-b2b6-66a74f5d28cd` (`healthy: true`). GitHub health is not degraded. Heartbeat and SIGTERM → stopped were observed; audit-owned workers/web servers were stopped after verification. Local Postgres/Mailpit and the owner-verified DEMO records remain available.

**Open issues / blockers: none for Phase 12. Owner inputs still needed: none locally. Next prompt readiness: READY.** Staging/production credential registration remains an environment setup task before deployment, not a claimed deployment. The App-installation alternative is implemented but the live audit used the server token. Conservative request serialization is documented above; no large-cohort throughput guarantee is claimed.

All P12-AC-1…6 and AC-OSS-01…03 are met. Only intended Phase 12 changes and inherited Phase 9–11 work remain, unstaged and uncommitted. Start Phase 13 in a fresh chat using its kickoff prompt and this handoff.
