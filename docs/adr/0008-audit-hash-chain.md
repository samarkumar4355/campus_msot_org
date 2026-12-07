# ADR-0008: Defer the optional daily audit hash chain

- **Status:** Deferred
- **Date:** 2026-12-04
- **Refs:** plan.md §14.3, §10.6; prompts.md 24.3 and §15.3

## Decision

Retain append-only audit storage and verify runtime INSERT/SELECT access with UPDATE, DELETE and TRUNCATE denied. Run AC-OPS-02 against every registered audited operation. Do not add a daily hash chain or advertise cryptographic tamper evidence in this prompt.

A chain stored beside the audit rows under the same database administrator would not independently prove that an administrator did not rewrite both. A useful design needs an externally retained anchor and a separately controlled signing/verification authority. The hosting, backup/operations owner and retention/legal review are Phase 25/OQ-14/OQ-24 inputs; no external anchoring service is approved here.

## Requirements before adoption

Specify canonical serialization, schema/version tags, deterministic ordering by timestamp plus ID, UTC or IST day boundaries, late/backfilled records and retries/concurrent inserts. Define the five-year retention rollover so an expired segment can be removed by an authorized archival process without making every later segment unverifiable. Establish anchor custody, permissions, restore reconciliation and an independently runnable verifier that detects edits, omissions, reorderings and broken predecessor digests.

Existing audit records and their five-year policy remain intact. The application purge never updates or deletes audit rows. Runtime permission tests detect unauthorized mutation; they do not prove resistance to a database-owner compromise. Revisit when the operations owner and independently retained anchor are defined, or when the threat/compliance requirements demand it. No schema or runtime rollback is needed for this documented deferral.
