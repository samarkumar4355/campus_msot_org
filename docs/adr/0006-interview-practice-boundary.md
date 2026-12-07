# ADR-0006: Interview Practice Boundary and Deferral

- **Status:** Accepted (Phase 5)
- **Date:** 2026-11-27
- **Context:** Product decisions D-2 and D-3 (`prompts.md` §3, §12.1) defer the full Interview Practice product (online IDE, isolated code runner, topic library, mock tests, contests, diagrams, and CMS) to a separate future milestone while requiring the public route boundary and an honest `/practice` placeholder in the current portal.

## Decision

1. **Public-only access model:**
   - `/practice` is public and requires no login. In the current build it renders an honest placeholder describing what is planned ("Coming in a later milestone") with zero fake IDE, contest, or non-functional controls.
   - Any signed-in convenience overlays added later (such as `/api/v1/me/practice-summary`) must be fetched client-side from member API endpoints with `Cache-Control: private, no-store` and `401` fallback to anonymous local state, never baked into cached public HTML (`plan.md` CR-17).

2. **Reserved routes (`apps/web/src/lib/routes.ts`):**
   - `RESERVED_PRACTICE_ROUTES`: `/practice/*`, `/ide`, `/ide/*`, `/mock-tests*`, `/contests*`, `/learn*`.
   - Until the Interview Practice milestone lands, `apps/web/src/proxy.ts` treats these paths as public and issues a `307` redirect to `/practice` without redirecting through `/login`.

3. **Future module isolation:**
   - The future implementation will live in an App Router `(practice)` route group (`apps/web/src/app/(practice)/`) and a dedicated workspace package (`packages/practice`).
   - Future practice code may call only public practice route handlers (with rate limits and Turnstile/quota controls) and content DAL functions scoped to public practice tables (`DS-6` `content_editor` role).
   - Future practice code **must never** import member/student DAL functions directly (any member-facing feature must go through explicitly authorized, `project()`-ed endpoints), **must never** expose answer keys or hidden tests, and **must never** weaken the `/app`, `/admin`, `/hq`, or `/api` server guards or `proxy.ts` security headers.

## Consequences

- Public visitors can inspect `/practice` and reserved routes redirect cleanly without hitting login walls or 404s.
- Student data remains strictly isolated behind authenticated zone guards and `Scope`-backed DAL functions.
- Future Interview Practice phases (`IP-1`…`IP-8`) have clean, non-conflicting route and package boundaries ready when scheduled.
