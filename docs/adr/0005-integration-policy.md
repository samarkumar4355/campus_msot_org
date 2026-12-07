# ADR-0005: External integration policy

- **Status:** Accepted
- **Date:** 2026-11-27
- **Refs:** plan.md §12; prompts.md G4, G11, G15, §13; OQ-06

## Context

Leaderboards, the Open Source Tracker and readiness depend on data from coding platforms. The legacy
app wrote `Math.random()` "stats". Some platforms offer official APIs (GitHub, Codeforces); others
(LeetCode, CodeChef) have no supported public API, and scraping raises terms-of-service and
reliability risks.

## Decision

- **Official APIs only.** GitHub (OAuth for ownership, plus a GitHub App or fine-grained token for PR
  sync, Phase 12) and the Codeforces public API (Phase 11).
- **LeetCode and CodeChef are manual by default:** students submit stats, admins verify them
  (Phase 14). An automated LeetCode adapter is built only if the owner approves OQ-06 in writing;
  a CodeChef adapter only if CodeChef grants API access.
- **No fabricated data (G4/G5).** Every metric carries an honest data state (live, stale,
  unavailable, manual-verified, …), and a provider counts as working only after it has been tested
  against the real service.
- Adapters live in `packages/integrations`, return `{ data, availability, error }`, and never write to
  the database; the worker persists results.
- **No project data to unapproved third parties (G15)**, including tool telemetry and feedback endpoints.
- Automated opportunity ingestion is deferred and conditional (prompts.md §13).

## Alternatives considered

- **Scraping LeetCode/CodeChef:** fragile, possibly against their terms, and liable to break silently.
- **Unofficial community APIs:** unknown availability and data provenance.

## Consequences

- Manual stats need a verification workflow and stale indicators.
- Rate limits are respected with a shared HTTP client and per-platform limiters (Phase 11).
- Credentials (`GITHUB_*`) are owner inputs and live only in the environment (G6).
