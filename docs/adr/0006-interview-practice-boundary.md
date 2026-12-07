# ADR-0006: Interview Practice Boundary and Incremental Delivery

- **Status:** Accepted; updated for owner-authorized incremental implementation
- **Date:** 2026-11-27 (updated 2026-12-07)
- **Context:** Product decisions D-2 and D-3 (`prompts.md` §3, §12.1) originally deferred Interview Practice to a later milestone. The owner subsequently directed that local implementation begin. Phase 25 remains blocked; this direction does not authorize deployment or a public content launch.

## Decision

1. **Public-only access model:**
   - `/practice`, valid `/practice/[category]`, and valid `/practice/[category]/[topic]` routes are public and require no login.
   - `/practice/questions` and `/practice/roadmaps` are public index previews. The catalogue contains static track and topic outlines, clearly labelled as previews. It does not expose published lessons, questions, answers, metrics, student data, progress tracking, or code execution.
   - Any signed-in convenience overlays added later (such as `/api/v1/me/practice-summary`) must be fetched client-side from member API endpoints with `Cache-Control: private, no-store` and `401` fallback to anonymous local state, never baked into cached public HTML (`plan.md` CR-17).

2. **Reserved and unfinished routes (`apps/web/src/lib/routes.ts`):**
   - `/ide`, `/ide/*`, `/mock-tests*`, `/contests*`, and `/learn*` remain public paths that redirect with `307` to `/practice`.
   - Unknown category slugs return 404. Other unimplemented `/practice` routes remain unavailable until their pages are built.

3. **Draft and publication boundary:**
   - The CMS may create original content drafts. Draft and in-review content is never returned by public routes.
   - Database-backed practice topics and content versions remain private in anonymous field
     projections, including rows marked published, until a published-only reader exists. Public
     previews use static catalogue data.
   - Publishing remains unavailable until the owner reviews rights and explicitly approves publication.
   - CMS access is unresolved. Existing `practice:manage` authorization permits Super Admin and `content_editor`; do not grant either role or expose CMS workflows until the owner confirms the policy.

4. **Approved feature boundaries:**
   - Anonymous mock-test result tokens are valid for 7 days; anonymous attempt rows are purged after 30 days.
   - JavaScript, TypeScript, and Python execution runs in the visitor's browser only. Do not add a server runner or server judge.
   - Diagrams are original and accessible, based on `plan.md`; no separate handwritten diagram is required.
   - Do not expose a public leaderboard. Promotional content stays disabled until ownership and speaker consent are recorded.
   - Practice scores remain separate from campus readiness.

5. **Module isolation:**
   - Current catalogue, outline, and index preview pages live under the existing public shell. Future content, attempt, and runner modules must use explicitly scoped public practice data interfaces.
   - Practice code **must never** import member/student DAL functions directly. Member-facing features require explicitly authorized, projected endpoints.
   - Practice code **must never** expose answer keys or hidden tests, and **must never** weaken the `/app`, `/admin`, `/hq`, or `proxy.ts` security guards.

6. **Remaining product gates:**
   - Public lesson/question publishing remains blocked until the owner approves content rights.
   - Personalized student progress requires its own consent and authorization design; do not link practice scores to readiness.
   - Any future server-side code runner requires a separate owner decision and isolated infrastructure.

## Consequences

- Anonymous visitors can browse the catalogue, track/topic outlines, and preview indexes without a login wall.
- No preview page claims that lessons, questions, progress, or execution are live.
- Draft content remains private until owner rights approval; public leaderboard and promotional content stay disabled.
- Phase 25 remains `BLOCKED`; the current local implementation is not a phase audit or launch approval.
- Student data remains isolated behind authenticated zone guards and `Scope`-backed DAL functions.
