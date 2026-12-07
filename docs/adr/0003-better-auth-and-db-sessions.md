# ADR-0003: Better Auth with database sessions

- **Status:** Accepted (implemented in Phases 4 and 6)
- **Date:** 2026-11-27
- **Refs:** plan.md §7.2, §10.1, §2.3 (L1, L4, L5); prompts.md D-5

## Context

The legacy app let anyone register as an admin, kept a 7-day JWT in `localStorage` with no
revocation, and shipped a hard-coded fallback secret and a default admin password. The new portal
must admit only roster-verified Mirai students, support MFA for HQ, and let users revoke sessions.

## Decision

- **Better Auth**, self-hosted, storing users and sessions in our own Postgres.
- **Database-backed sessions in HttpOnly, Secure, SameSite cookies.** No tokens in `localStorage`.
- Email and password with email verification and rate limiting; **TOTP MFA mandatory for Super Admin**.
- **No public self-registration.** Students enter only through custom roster-activation endpoints
  (domain allowlist from the `allowed_email_domain` table; the production domain is an owner input,
  OQ-01). Staff enter by invitation. The first Super Admin is created by a server-side CLI.
- Session listing and revocation are first-class features (Phase 6).

## Alternatives considered

- **Auth.js:** now maintained by the Better Auth team; Better Auth is the forward path for new work.
- **Clerk (hosted):** per-user cost and third-party data residency for student data.
- **Custom auth:** more security-critical code to own and audit.

## Consequences

- `BETTER_AUTH_SECRET` (Phase 4) is a required production secret, set only in the environment.
- The library's API can drift between releases; Phase 4 must check its current docs, not memory (G4).
- Authorization stays a separate, server-side layer (Viewer, Scope, policies, projectors: Phase 5).
