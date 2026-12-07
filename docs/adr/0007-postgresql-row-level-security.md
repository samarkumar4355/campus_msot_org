# ADR-0007: Defer PostgreSQL row-level security

- **Status:** Deferred, with explicit adoption criteria
- **Date:** 2026-12-04
- **Refs:** plan.md §10.2, §19.1 R4; prompts.md 24.3 and §15.3

## Decision

Keep the current branded Scope, scoped SQL, server action/route policies and field projections. Do not enable partial RLS in this prompt. This leaves DAL bugs as a residual cross-campus risk; RLS is not claimed implemented. The authorization matrix, IDOR cases, public crawler and payload allowlists remain mandatory checks.

## Evaluation

Direct campus predicates apply to student, batch, role grants, work items, imports, academic/assessment data, events, clubs and campus-owned opportunities. Other rows derive campus through a student, batch, work item or parent job: enrolments, sections, profiles, platform accounts/metrics, reviews, club membership, opportunity targets and snapshot rows. A policy on student alone would leave direct child-table reads/writes unprotected.

The current permission model also includes global HQ access, cohort/own-student scope, member cross-campus directory reads and explicitly public events. Global auth tables are needed before a campus scope exists. Worker jobs legitimately recompute/read multiple campuses, render captured export scopes and purge globally; pg-boss manages its own transactions. They need explicit service policies and separation from interactive request authority, not an implicit bypass based on missing context.

The runtime uses a node-postgres pool (`packages/db/src/client.ts`). A sequence of pool queries does not pin a connection. Some DAL reads execute before an action's mutation transaction, and imports/exports/jobs use independent or nested transactions. Enabling policies before moving every scoped operation onto one bound executor would cause outages or encourage overly broad bypasses.

PostgreSQL makes `SET LOCAL` transaction-scoped and cancels it on rollback to an earlier savepoint. Session-level SET can persist after commit and leak into another pooled request. See [PostgreSQL SET](https://www.postgresql.org/docs/17/sql-set.html). Policies need both read predicates and write checks; absent policies deny access once RLS is enabled. Owners usually bypass RLS, as do superusers/BYPASSRLS roles. See [PostgreSQL row security](https://www.postgresql.org/docs/17/ddl-rowsecurity.html).

## Adoption criteria and test impact

1. Inventory every direct/indirect tenant table and every interactive, worker, auth and migration execution path; define public, self/cohort, campus and HQ policies without widening current rights.
2. Introduce one transaction-bound request executor. Set server-derived campus IDs, student/cohort identity, audience and service authority with transaction-local set_config/SET LOCAL on that same connection before any protected query. Missing/malformed context must deny, not grant global access. Never accept policy context from client input.
3. Keep campus_app separate from the owner and without superuser/BYPASSRLS privileges. Decide FORCE RLS and explicit worker-role/service policies after reviewing ownership, migration/backups and job transactions. A custom setting is not protection against a compromised process that can assert arbitrary authority.
4. Test two tenants interleaving on a small pool; commit, rollback, savepoints, cancelled requests, exceptions and transaction-pooling deployment mode. Assert no context survives reuse. Cover protected parent and child SQL directly, as well as the complete existing matrix, exports, jobs, global HQ and public routes. Measure query-plan and throughput effects before enabling policies.
5. Add reviewed expand/migrate/contract migrations and a recovery procedure; rerun all security and browser gates. Revisit at the hosting/pool selection in Phase 25 and after any material authorization incident or isolation-model change.

## Consequences and recovery

No policy or schema migration is added; no existing runtime privilege is broadened. Audit INSERT/SELECT-only permissions remain enforced and tested. This deferral and its residual risk are recorded in prompts.md §15.3. Reverting this ADR changes documentation only; enabling RLS later requires a separate reviewed implementation with the checks above.
