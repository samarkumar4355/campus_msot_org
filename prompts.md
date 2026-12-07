# Campus MSOT: Build Phases and Execution Prompts

| | |
|---|---|
| **Purpose** | The execution manual for building the Campus MSOT portal phase by phase in Claude Code. |
| **Planning pass date** | 2026-11-27 |
| **Source of truth** | `plan.md` (repo root; 21 sections plus appendix, 2,756 lines). The execution master prompt *"Build Phases and Execution Prompts"* overrides it where stated in §3. |
| **Status** | Phases 1–24 PASS; Phase 25 BLOCKED. See `IMPLEMENTATION_STATUS.md` and `PHASE_HANDOFF.md`. |

> Do not begin a later phase until the current phase's final audit records PASS. Interview Practice
> development is separately authorized in §3; it does not change Phase 25's BLOCKED status.
>
> **One phase = one fresh Claude Code chat.** Run that phase's prompts in order, in the same chat. Start the next phase in a **new** chat, and only after the current phase's final audit records **PASS**.

**Contents**

- [0. How to use this file: global rules, protocol, checks](#0-how-to-use-this-file-global-rules-protocol-checks)
- [1. Project overview and scope](#1-project-overview-and-scope)
- [2. Source-of-truth documents and inspection findings](#2-source-of-truth-documents-and-inspection-findings)
- [3. Latest product decisions and explicit overrides](#3-latest-product-decisions-and-explicit-overrides)
- [4. In scope now, deferred, and external dependencies](#4-in-scope-now-deferred-and-external-dependencies)
- [5. Role and route access summary](#5-role-and-route-access-summary)
- [6. Priority-ranked feature list with dependency rationale](#6-priority-ranked-feature-list-with-dependency-rationale)
- [7. Requirement traceability matrix](#7-requirement-traceability-matrix)
- [8. Phase map](#8-phase-map)
- [9. Phase prompts](#9-phase-prompts)
- [10. Starting a new chat for the next phase](#10-starting-a-new-chat-for-the-next-phase)
- [11. Global definition of done and final system audit](#11-global-definition-of-done-and-final-system-audit)
- [12. Deferred: Interview Practice roadmap](#12-deferred-interview-practice-roadmap)
- [13. Deferred and conditional: automated opportunity ingestion](#13-deferred-and-conditional-automated-opportunity-ingestion)
- [14. Project-owner input checklist (by phase)](#14-project-owner-input-checklist-by-phase)
- [15. Risks, assumptions, unresolved decisions, external limitations](#15-risks-assumptions-unresolved-decisions-external-limitations)

---

## 0. How to use this file: global rules, protocol, checks

Every prompt in §9 starts with the line *"Follow prompts.md §0."* That one line pulls in **all** of the rules below. Claude Code must open this file and apply them.

### 0.1 Global rules (G1–G16)

| # | Rule |
|---|---|
| **G1 Check before continuing** | Before new work, verify that the previous prompt's deliverables exist **and work**: files, tests, migrations, runtime behaviour. Never infer completion from conversation text or from `IMPLEMENTATION_STATUS.md` alone. |
| **G2 No skipping, no false completion** | Do not skip a failing check. Do not mark a task done while any part is incomplete. Report blockers plainly. |
| **G3 No destructive operations** | Do not run any of the following:<br>• `git reset --hard`, `git clean`, `git checkout -- .`, or `git restore` of the deleted legacy files<br>• force-push<br>• dropping or truncating a non-disposable database<br>• deleting user data<br><br>Local disposable databases may be reset **only** through the guarded `pnpm db:reset:local` script (created in Phase 2). It refuses to run unless the host is local and the DB name ends in `_dev` or `_test`. |
| **G4 No fabricated integrations** | Never invent API endpoints, fields, statistics, credentials or successful responses. Check provider behaviour against official docs or real calls. Record limitations. A provider counts as "working" only after it has been tested against the real service. |
| **G5 No fake completion or fake data** | No mock or static data may be presented as live. Demo fixtures:<br>• live only in `seed:dev` and tests<br>• use the reserved `.test` TLD (e.g. `@students.mirai.test`)<br>• are labelled `DEMO`<br><br>`seed:prod-bootstrap` never creates users or students. Deferred features show an honest placeholder, never fake controls. |
| **G6 No secrets in version control** | Only `.env.example` (no values for secrets) is committed. Never print secret values in reports; refer to them by variable name. Never ask the user to paste secrets into tracked files. |
| **G7 Server-side security** | All authorization goes through the authz layer: `getViewer`, `can`, `scopeFor`, the branded `Scope`, `action()`, and field projectors (plan.md §10.2). Hiding UI is never a control. Inputs are validated with Zod on the server. Sensitive mutations are audited. |
| **G8 Backward-compatible transitions** | The app must build and run after every prompt. Schema changes use expand → migrate → contract. Each migration comes with a rollback or recovery note in the report. |
| **G9 Repository conventions** | Use the plan.md §7 stack:<br>• pnpm workspace<br>• Next.js 16 App Router<br>• Drizzle ORM + PostgreSQL<br>• Better Auth<br>• Zod<br>• pg-boss<br>• Tailwind v4 + Radix<br>• Vitest + Playwright<br>• TypeScript `strict`<br><br>**Before writing any Next.js code, read the relevant guide in `node_modules/next/dist/docs/`.** Next 16 differs from older versions: `proxy.ts` replaces `middleware.ts`, and there are Cache Components. Follow the folder layout in plan.md §7.4. |
| **G10 Dependencies are justified** | For each new dependency, state why it is needed, whether it is maintained, its licence and any security notes. Prefer existing dependencies. |
| **G11 Scope control** | Do only the current prompt's task, plus fixes it requires. **Do not implement:**<br>• the deferred Interview Practice module (§12)<br>• automated opportunity ingestion (§13)<br>• automated LeetCode or CodeChef adapters, unless OQ-06 is approved in writing<br>• any later phase's features |
| **G12 Evidence-based reporting** | Report the commands actually run and their actual results (pass/fail counts, error excerpts). Never report intended results. |
| **G13 No commits, push, deploy or production operations** | Do not commit, push, deploy, or touch any non-local database unless the user explicitly asks in the current chat. The user may commit after a phase passes. |
| **G14 Context discipline** | If the chat's context is running low, stop at a safe point. Write the exact resume point to `PHASE_HANDOFF.md` and say so. Never claim partial work is complete. |
| **G15 Project-data privacy** | Never send repository contents, student data or personal details to third-party services other than the integrations specified in plan.md. That includes tool telemetry, "feedback" or field-report endpoints, unless the owner approves. Use synthetic data in development. |
| **G16 Precedence and conflicts** | Order of authority: prompts.md §3 overrides → plan.md → existing code. If a real conflict or an unanswered owner decision blocks correct implementation, stop. Record it in `IMPLEMENTATION_STATUS.md` and ask the user for that specific decision. Never weaken a scoring formula, visibility default, role right or data definition to simplify the work. |

### 0.2 Prompt protocol (every prompt follows these steps)

1. **Read** the plan.md sections and files named in the prompt.
2. **Precheck (G1):** confirm the named deliverables of the previous prompt exist and pass their checks. If not, stop and report.
3. **Inspect** the existing code before editing. Reuse sound work instead of replacing it.
4. **Implement** only the listed deliverables.
5. **Test:** add or extend the tests listed (unit, integration, authorization matrix, E2E as stated).
6. **Run checks** (§0.3) and fix failures that fall within scope.
7. **Report** in the §0.4 format.
8. **Gate:** apply the prompt's completion gate. Never continue to the next prompt while this prompt is incomplete.

### 0.3 Standard checks

These scripts are created in Phase 1 and extended in later phases.

| Name | Command | When |
|---|---|---|
| **CHECKS** | `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build` | Every implementation prompt, from Phase 1 on |
| **DB-CHECKS** | `pnpm db:reset:local && pnpm db:migrate && pnpm db:seed:dev`, then `pnpm test` | Whenever the schema or seeds change (from Phase 2) |
| **E2E** | `pnpm e2e` (Playwright: desktop plus 390 px mobile project) | Whenever a UI flow changes (from Phase 3) |
| **AUTHZ** | `pnpm test:authz` (generated authorization matrix) | Whenever an action, route or projector is added (from Phase 5) |

Before running tests: start local services with `docker compose up -d` (Postgres and Mailpit). `psql` is not installed on the host, so use `docker compose exec db psql …` when SQL inspection is needed.

### 0.4 Report format (end of every prompt)

```
REPORT — Phase N · Prompt N.k
Changed files: …
Behaviour delivered: …
Tests added/changed: …
Checks run (actual results): …
Decisions/deviations (with reason): …
Open issues / blockers: …
Owner inputs still needed: …
Next prompt readiness: READY | NOT READY (why)
```

### 0.5 Phase status values and gate

| Status | When to use it |
|---|---|
| `PASS` | Every acceptance criterion of the phase is met and every applicable check passes. |
| `BLOCKED` | Progress needs owner input, a credential, an unavailable external service, or a product decision. State the precise blocker and ask only for it. |
| `NOT PASS` | Anything else is incomplete. Give the smallest remediation list. |

- Only a final audit prompt can mark a phase `PASS`.
- On `PASS`, the audit ends with exactly: **"PHASE N PASSED — you may start Phase N+1 in a new Claude Code chat using its Phase Kickoff prompt."**
- On `BLOCKED` or `NOT PASS`, the audit never authorizes moving forward.

### 0.6 Status and handoff files

- **`IMPLEMENTATION_STATUS.md`** (root): one entry per phase. Each entry records:
  - status;
  - prompts completed, with evidence;
  - deliverables;
  - commands and results;
  - tests passed, failed or not run, each with a reason;
  - known defects;
  - owner inputs needed;
  - setup, migration or seed actions;
  - next phase and its prerequisites.
- **`PHASE_HANDOFF.md`** (root): the latest handoff only. It records the repo state, architectural decisions, interfaces added or changed, commands to resume, warnings, and the exact resume point if the work was interrupted.

---

## 1. Project overview and scope

**Campus MSOT** is a single web application for every Mirai School of Technology campus (plan.md §1). It has these surfaces:

| Surface | Status in this roadmap |
|---|---|
| **Member portal** for verified, activated Mirai students: dashboard and readiness, programming leaderboards, Open Source Tracker, opportunities, directory, profiles, own work | **Build now** |
| **Campus Admin console** (Campus Manager, Faculty Coordinator, President, Vice President), limited to one campus | **Build now** |
| **Mirai HQ / Super Admin console**: campuses, admins, academic marks, readiness configuration and snapshots, cross-campus reports, settings | **Build now** |
| **Public pages**: landing, public campus pages, public events, legal/help, plus the **Interview Practice placeholder** | **Build now** (placeholder only for practice) |
| **Interview Practice product**: IDE, runner, content library, practice mock tests, contests, diagrams | **Separate milestone (§12); incremental local implementation is authorized, but the feature and release acceptance remain incomplete.** |
| **Automated opportunity ingestion** (external APIs and feeds) | **Deferred and conditional** (§13). Manual opportunities are built now. |

---

## 2. Source-of-truth documents and inspection findings

| Document or source | Findings |
|---|---|
| `plan.md` (root, untracked) | The complete technical plan:<br>• requirement IDs (plan.md §3.3)<br>• permission matrix (§4.3), field visibility (§4.5)<br>• route map (§5)<br>• stack (§7), data model (§9), security (§10), modules (§11), integrations (§12)<br>• scoring (§13), import/export (§14), UX (§15)<br>• roadmap (§16), acceptance criteria (§17.2)<br>• open questions OQ-01…OQ-28 (§20), launch checklist (§21) |
| Git state at 2026-11-27 | Branch `main`, HEAD `9b79ad9`. **84 of 85 tracked files are deleted in the working tree (uncommitted)**: the whole legacy `client/` (Next 16 + Tailwind 4) and `server/` (Express + MongoDB) apps. Only `.gitignore` remains, plus the untracked `plan.md`. The legacy code is readable through `git show 9b79ad9:<path>`. Its critical defects are listed in plan.md §2.3. |
| Existing application code | **None in the working tree.** No current requirement is implemented. Legacy code is reference only (theme tokens, IA ideas). Its auth, authorization and data layers must not be reused (plan.md §2.3–§2.5). |
| Package manager and scripts | None present. Host toolchain: **Node v24.19.0, pnpm 11.24.0, corepack 0.34.6, Docker 29.9.3**. `psql` is not installed (use Docker). |
| Tests, env examples, CI | None present. |
| Reference material | InterviewBit `/practice` screenshot (interpreted in plan.md §15.5). The handwritten requirements diagram is **missing** (OQ-18). The older "Campus MSOT specification" is missing; plan.md carries it forward. |
| Parent-directory `AGENTS.md` (`/Users/apple/Desktop/AGENTS.md`) | Suggests a code-search tool and **automatic submission of tool "field reports" to an external service**. Under G15, implementation chats must not send project data externally without owner approval. |

**Inconsistencies found in plan.md, and how they are resolved:**

- **CAMP-01** is referenced in plan.md §2.3, §5.2 and §9 but is not defined in the register (§3.3). It is treated here as *"Campuses, batches and sections are data-driven; a new campus needs no code change"* (HQ-02).
- plan.md §16 puts Interview Practice (Phases 5a and 5b) and opportunity source adapters (T4.4) in the MVP. **Overridden** by §3 below.
- plan.md §16 T1.11 builds the export framework in its Phase 1. Here it is built in Phase 8, with the first real list. The requirement is unchanged.

---

## 3. Latest product decisions and explicit overrides

| ID | Decision (from the execution master prompt) | Effect on plan.md |
|---|---|---|
| **D-1** | **Build now:** all core student, campus-admin and HQ functionality in plan.md. | Unchanged scope for all requirement IDs except those listed below. |
| **D-2** | **Interview Practice was initially deferred** to a separate later milestone. The owner later authorized incremental local implementation of the full Interview Practice product. Content must remain draft-only until the owner reviews rights and approves publication. | The feature roadmap remains in §12. Local implementation does not pass Phase 25, authorize publication of unreviewed content, or authorize deployment; see the verified slice in `IMPLEMENTATION_STATUS.md`. |
| **D-3** | **Public practice content only:** `/practice` and implemented category outlines may be public when they contain no student data. Unfinished routes stay reserved or return 404; any user-specific practice data requires authenticated server-side authorization. | The other public routes come from the plan.md route map and contain no student data: `/`, `/campuses/[slug]`, `/events` (public events only, CR-16), `/about`, `/help`, `/privacy`, `/terms`, and the auth pages. |
| **D-4** | **Opportunities:** full manual module now. **Automated ingestion is a separate conditional sub-phase.** | plan.md §6.7, §11.6 imports, §12.1 opportunity sources, T4.4, AC-OPP-04 (import part), and the `opportunity_source` / `opportunity_candidate` tables move to §13. Manual CRUD, eligibility, filters, targeting, bookmarks and the lifecycle (auto-archive) stay in Phase 18. |
| **D-5** | **Auth:** only an approved Mirai student email domain can activate. **Do not guess the domain.** | plan.md records `msot-hiet.org` as an *observed, unconfirmed* candidate (OQ-01). Implementation uses a DB-managed allowlist (`allowed_email_domain`). Dev and test use `mirai.test`. The production value is an owner input (§14). |
| **D-6** | Super Admin has global access. Campus admins (including the President) have full permitted access to their assigned campus only. Students see their own private data plus what the product rules allow. Public visitors see only public routes and fields. All of this is enforced on the server. | Matches plan.md §4. The permission matrix (§4.3) and field visibility (§4.5) are kept unchanged. |
| **D-7** | Readiness assessment scores (aptitude, mock interview, GD, DSA, OS, DBMS, CN, OOP, SD) are **not** the deferred practice module. They are admin-entered records (plan.md CR-14) and are **built now** (Phase 15). | Online practice tests feeding readiness (OQ-20) are deferred together with Interview Practice. |
| **D-8** | **No Docker (2026-12-07).** Database and file storage are Supabase only (dev/test/production projects, app databases `campus_msot_*` owned by `campus_owner`); the web app is hosted on Vercel; development email uses native Mailpit. See ADR-0009, `docs/setup/supabase.md`, `docs/setup/vercel.md`. | Overrides every Docker/Compose, container-image, `infra/`, `pg_dump`/age backup, restore-drill and release-adapter instruction in plan.md and in this file (including Phase 25 prompts). CI keeps throwaway Postgres/Mailpit service containers only. |

**Owner authorization (2026-12-07):** Work on Interview Practice may proceed incrementally despite the original D-2 deferral. This is local feature development only: Phase 25 remains `BLOCKED`, and no deployment is authorized.

**Interview Practice decisions (2026-12-07):**

| Area | Approved implementation boundary |
|---|---|
| Content | Create original drafts, but keep them unpublished until the owner reviews content rights and approves publication. |
| Mock-test attempts | Anonymous result tokens are valid for 7 days; anonymous attempt rows are purged after 30 days. |
| Code execution | Browser-only JavaScript, TypeScript, and Python. Do not build a server runner or server judge. |
| Diagrams | Create original accessible diagrams from `plan.md`; a separate handwritten diagram is not required. |
| Leaderboards | Do not expose a public leaderboard. |
| Promotions | Keep promotional content disabled until ownership and speaker consent are recorded. |
| Readiness | Practice scores remain separate from campus readiness; do not feed practice attempts into readiness. |
| CMS access (pending owner confirmation) | Existing `practice:manage` authorization permits Super Admin and `content_editor`. Do not grant either role or expose CMS workflows until the owner confirms the intended access policy. |

---

## 4. In scope now, deferred, and external dependencies

| Category | Items |
|---|---|
| **In scope now** | Foundation; data layer; design system; authentication and activation; authorization and route boundaries; HQ structure and admin management; student records, CSV export and import; onboarding and profiles; the integration framework; Codeforces; GitHub and the Open Source Tracker; work items and verification; manual LeetCode, CodeChef and GFG stats and the programming leaderboards; academics and assessments; the readiness engine, dashboard and snapshots; opportunities (manual); events, clubs and the public events page; directory and profile view; campus-admin overview; HQ overview and reports; PDF exports; hardening; release readiness. |
| **Deferred (§12)** | The remaining Interview Practice product (published learning content, IDE/runner, practice mock tests, contests, diagrams, widgets and personal progress), OQ-20, OQ-27, the practice part of OQ-28. The initial local hub and track-outline slice is separately authorized above. |
| **Deferred and conditional (§13)** | Automated opportunity ingestion (Adzuna, ATS boards, RSS, partner feeds), with its review queue and deduplication pipeline. |
| **Conditional, behind owner decisions** | Automated LeetCode adapter (OQ-06; default manual), CodeChef adapter (only if CodeChef grants API access), Google/Microsoft SSO (OQ-02c), blogs and newsletters (OQ-19), PostgreSQL RLS as defence in depth (decided in Phase 24). |
| **External dependencies** | GitHub OAuth App plus a GitHub App or fine-grained token (Phase 12); the Codeforces public API (Phase 11); an SMTP or transactional email provider (Mailpit locally; production in Phase 25); hosting, managed Postgres and backups (Phase 25); Sentry (Phase 25). |

---

## 5. Role and route access summary

### 5.1 Who can access what

Full detail is in plan.md §4.3 and §4.5.

| Actor | Can access | Never |
|---|---|---|
| **Anonymous** | `/`, `/campuses/[slug]`, `/practice` (placeholder), reserved practice paths (redirect to `/practice`), `/events` (public events), `/about`, `/help`, `/privacy`, `/terms`, `/login`, `/activate*`, `/forgot-password`, `/reset-password`, `/staff/accept` | Any student data, `/app/*`, `/admin/*`, `/hq/*`, member APIs (401, no data, noindex) |
| **Student, activated but profile incomplete** | Public routes, `/app/onboarding`, `/app/me/settings` | Other member modules (`PROFILE_INCOMPLETE`) |
| **Student, verified and profile complete** | `/app/*`, own private data, permitted fields of other students, cohort leaderboards | Admin and HQ zones, other students' private fields, ranks beyond the cohort (unless HQ enables them) |
| **Campus admin** | `/admin/*`, scoped to the assigned campus only (from `role_assignment.campus_id`; never from the request) | Other campuses (404/403 plus audited `authz.denied`), academic mutations, role management, campus CRUD, global settings |
| **Super Admin** | `/hq/*` plus every campus; MFA is mandatory | — |

### 5.2 Route zones

| Zone | Status |
|---|---|
| Public `/` | Built in Phase 5; extended in Phase 19 (`/events`) and Phase 25 (legal text) |
| `/practice/**` | Reserved for Interview Practice. Placeholder only. Module boundary is ADR-0006 (Phase 5). |
| `/app` | Member portal, built progressively in Phases 6, 10 and 12–20 |
| `/admin` | Campus admin console, Phases 8–21 |
| `/hq` | HQ console, Phases 7–23 |
| `/api` | Better Auth, exports, health, `me` endpoints |

Legacy URL redirects (plan.md §5.7) are added in **Phase 25**, when every target route exists.

---

## 6. Priority-ranked feature list with dependency rationale

| Rank | Feature | Depends on | Why it sits here |
|---|---|---|---|
| 1 | Repo foundation, tooling, CI, env | — | Everything builds on it. The working tree currently holds no app. |
| 2 | Core schema, DB tooling, seeds | 1 | Auth, authz and every module need campuses, batches and students. |
| 3 | Design system and shells | 1 | Every UI phase after this reuses the components. Building them first avoids rework. |
| 4 | Authentication core | 2, 3 | Sessions are needed before authorization can identify viewers. |
| 5 | Authorization core and route boundaries | 2, 4 | Every data feature must go through Scope and projectors. The public and private boundary and the practice placeholder are fixed here. |
| 6 | Student activation and sessions | 4, 5 | Real students can only enter through roster activation. |
| 7 | HQ structure and admin management | 5 | Campuses, batches, sections and admin grants are needed before campus admins can work. |
| 8 | Student records and CSV export framework | 7 | Admin-managed rosters; the export framework is reused by every later list. |
| 9 | Student CSV import | 8 | Bulk rosters feed activation. The pipeline is reused for academics (15). |
| 10 | Onboarding gate and profile editing | 6, 8 | The required links unlock the member modules and feed the integrations. |
| 11 | Integration framework, worker, Codeforces | 10 | Shared sync and state model; the first official API. |
| 12 | GitHub integration and Open Source Tracker | 11 | Official API; feeds readiness (Projects & GitHub, Open Source). |
| 13 | Work items, verification queue, notifications | 8, 10 | The verified-only scoring rule needs verification. The queue is reused for manual stats (14). |
| 14 | Manual platform stats and programming leaderboards | 11, 13 | LeetCode and CodeChef need admin verification. Leaderboards need metrics from 11, 12 and 14. |
| 15 | Academic records and assessment scores | 9, 7 | Readiness inputs; reuses the import pipeline. |
| 16 | Readiness engine, config, ranks | 12–15 | Needs every input source. |
| 17 | Student dashboard and snapshots | 16 | Displays engine outputs. |
| 18 | Opportunities (manual) | 7, 5 | Independent domain; needs scoping and targeting. |
| 19 | Events, clubs, public events | 7 | Campus content; the public events page. |
| 20 | Directory and profile view | 10–14, 13, 5 | Profiles show links, stats, OSS and verified work, so they come after those exist. |
| 21 | Campus Admin overview | 8–20 | Aggregates every campus module. |
| 22 | HQ overview and reports | 8–21 | Cross-campus aggregates of every module. |
| 23 | PDF exports and export completion | 8, 21, 22 | All lists exist by now. |
| 24 | Hardening | All | Security, privacy, performance and accessibility across the whole system. |
| 25 | Release readiness and final acceptance | 24 | Production configuration, backups, runbooks, final audit. |

---

## 7. Requirement traceability matrix

Every requirement ID in plan.md §3.3 is listed below.

- Prompt references use the form `Phase.Prompt`. For example, `6.2` means Phase 6, Prompt 2.
- Acceptance evidence refers to plan.md §17.2 IDs (`AC-…`) or to phase acceptance criteria (`PN-AC-k`).
- **Deferred** items point to §12 or §13.

### 7.1 Public pages and Interview Practice

| Req | Requirement (short) | Phase → prompts | Acceptance evidence |
|---|---|---|---|
| PUB-01 | Public, free Interview Practice | **Deferred §12.** The boundary and placeholder are built in 5.4. | P5-AC-4; AC-PUB-01 (placeholder part) |
| PUB-02 | Public landing, about, help, legal pages | 5.4 (pages); 25.2 (final legal text) | P5-AC-4, P25-AC-4 |
| IP-01…11 | Topics, question bank, IDE, runner, mock tests, diagrams, contests, CMS, branding | **Deferred §12** (IP-1…IP-8) | AC-PUB-01…05, AC-PUB-07, AC-PUB-08, AC-PUB-09 practice part (all deferred) |
| CR-16 | Public `/events` page (public events only) | 19.2 | AC-PUB-09 (events part), P19-AC-3 |
| CR-17 | Practice landing widgets and privacy deviations | **Deferred §12** | AC-PUB-08 (deferred) |

### 7.2 Authentication and profiles

| Req | Requirement (short) | Phase → prompts | Acceptance evidence |
|---|---|---|---|
| AUTH-01 | Allowed domains only | 6.2 (allowlist check); 7.4 (domain settings UI) | AC-AUTH-01 |
| AUTH-02 | A roster record is required; no self-registration | 4.2 (sign-up disabled); 6.2–6.3 | AC-AUTH-02, AC-AUTH-08 |
| AUTH-03 | Email verification and activation | 6.2–6.3 | AC-AUTH-03 |
| AUTH-04 | Hashing, cookies, rate limits, reset safeguards | 4.2–4.4; 6.2 | AC-AUTH-06 |
| AUTH-05 | Logout and session revocation | 4.3; 6.4 | AC-AUTH-07 |
| AUTH-06 | Staff accounts created by Super Admin only | 4.4 (bootstrap CLI); 7.3 (staff invites) | AC-AUTH-08 |
| PROF-01 | Required profile fields | 10.3 | AC-AUTH-03, AC-AUTH-05 |
| PROF-02 | Optional profile fields | 10.4 | AC-AUTH-04 |
| PROF-03 | URL and handle normalisation | 10.2 | AC-PROF-06 |
| PROF-04 | The profile gate never blocks practice | 10.3 (`/practice` stays public) | AC-AUTH-05 |
| PROF-05 | Locked roster and academic fields | 10.4; 15.2 | AC-PROF-01 |
| PROF-06 | Profile modal plus shareable route | 20.3–20.4 | AC-PROF-04, AC-PROF-05 |

### 7.3 Work, coding platforms and open source

| Req | Requirement (short) | Phase → prompts | Acceptance evidence |
|---|---|---|---|
| WORK-01…04 | Projects, achievements, certificates, verification status, edit and correction rules | 13.2–13.4 | AC-PROF-02, AC-PROF-03, AC-RDY-02 |
| CP-01 | Programming tabs, LeetCode as default | 14.3 | AC-CP-01 |
| CP-02 | LeetCode fields | 14.2 (manual, verified; streak and calendar shown as "Not available") | AC-CP-02 |
| CP-03 | Codeforces fields | 11.4 | P11-AC-3 |
| CP-04 | CodeChef fields | 14.2 (manual) | AC-CP-02 |
| CP-05…07 | Per-platform metric, filters, scope | 14.3–14.4 | AC-CP-03 |
| CP-08 | Honest data states | 11.3; 14.3 | AC-CP-02 |
| OSS-01…06 | Tracker, detail, leaderboard, API use, policy, limitations | 12.2–12.5 | AC-OSS-01…03, P12-AC-5 |

### 7.4 Opportunities, academics and readiness

| Req | Requirement (short) | Phase → prompts | Acceptance evidence |
|---|---|---|---|
| OPP-01…05 | Portal, schema, filters, no sensitive inference, campus and HQ CRUD | 18.2–18.4 | AC-OPP-01…03, 05, 06 |
| OPP-06 | Imports, attribution, dedup, expiry, audit | Expiry, manual audit and archive: 18.4. **Automated import: Deferred §13.** | AC-OPP-04 (archive part, P18); import part deferred |
| ACAD-01…02 | Super Admin academic entry, import, audit; no campus-admin mutations | 15.2, 15.3, 15.5 | AC-ROLE-05, AC-ROLE-06, AC-RDY-08, AC-IMP-03 |
| RDY-01 | Weights and configuration | 16.2–16.3 | AC-RDY-01, AC-RDY-04 |
| RDY-02 | Assessment maxima, latest attempt, upsert by day | 15.4 | AC-RDY-07 |
| RDY-03 | Verified-only inputs, missing = 0, rounding, one implementation | 16.2, 16.4–16.5 | AC-RDY-02, AC-RDY-03, AC-OSS-04 |
| RDY-04 | Categories | 16.2–16.3 | AC-RDY-05 |
| RDY-05 | Ranks and dashboard | 16.4; 17.2 | P17-AC-1/2 |
| RDY-06 | Quarterly snapshots | 17.3 | AC-RDY-06 |

### 7.5 Dashboards, consoles, exports and reports

| Req | Requirement (short) | Phase → prompts | Acceptance evidence |
|---|---|---|---|
| DASH-01 | Student portal sections | 6.4 (member home shell); 17.2 (dashboard); sections land in 10, 12–14, 18–20 | P17-AC-1 |
| CA-01 | Campus overview | 21.2 | P21-AC-1 |
| CA-02 | Student management | 8.2–8.3; 9.2–9.3 | AC-IMP-01/02, P8-AC-* |
| CA-03 | Verification queue | 13.4; impact preview in 16.5 | AC-ROLE-07, AC-RDY-02 |
| CA-04 | Campus opportunities, events and clubs | 18.2; 19.2–19.3 | AC-OPP-02 |
| CA-05 | Admin team view | 21.3 | P21-AC-3 |
| HQ-01 | Cross-campus overview | 22.2 | AC-ROLE-06, P22-AC-1 |
| HQ-02 / CAMP-01 | Data-driven campus structure | 2.3; 7.2 | AC-ROLE-03 |
| HQ-03 | Admin management | 7.3 | AC-ROLE-02/03/04/08 |
| HQ-04 | Academic entry | 15.2–15.3 | AC-ROLE-06 |
| HQ-05 | Global controls | 7.4 (domains, scopes, toggles); 16.3 (scoring); 17.3 (snapshots); 19.3 (landing cards); 20.2 (privacy fields); 23 (exports) | P7-AC-4, P20-AC-1 |
| EXP-01…02 | Filtered CSV/PDF exports, scope-safe | 8.4 (framework, CSV); every list phase registers its list; 23.2–23.3 (PDF, completion) | AC-EXP-01…04 |
| IMP-01 | Student CSV import | 9.2–9.3 | AC-IMP-01, AC-IMP-02 |
| IMP-02 | Academic import (Super Admin) | 15.3 | AC-IMP-03 |
| RPT-01 | Reports | 22.3 | P22-AC-2 |

### 7.6 Privacy, integrations, security, reliability and UX

| Req | Requirement (short) | Phase → prompts | Acceptance evidence |
|---|---|---|---|
| PRIV-01 | No anonymous student data | 5.4–5.5; 24.2 (crawler) | AC-PUB-06, AC-PROF-05, AC-OPP-05 |
| PRIV-02 | Field-level visibility | 5.2 (registry); 20.2 (HQ editor) | P20-AC-1 |
| PRIV-03 | Private fields never reach the browser | 5.2 (projectors); every data prompt; 24.2 | AC-PROF-04 |
| PRIV-04 | Private notes never shown to students | 13.4 | P13-AC-4 |
| PRIV-05 | Email, phone, resume and academics hidden from other students | 5.2 (defaults); 20.4 | AC-PROF-04 |
| PRIV-06 | No binary uploads; URL validation; SSRF | 5.3 (URL util); 10.2; 24.2 | AC-PROF-03 |
| PRIV-07 | Retention, deactivation, archive | 8.3 (deactivation); 24.3 (purge jobs) | P24-AC-3 |
| INT-01 | Adapters, sync states, fallbacks | 11.3–11.4; 12.3; 14.2 | AC-CP-02, P11-AC-* |
| SEC-01 | Server-side authorization everywhere | 5.2–5.5; every phase extends AUTHZ; 24.2 | AC-ROLE-01 |
| SEC-02 | Rate limits | 4.3; 6.2 | AC-AUTH-06 |
| SEC-03 | CSRF, XSS, injection, secrets | 5.3–5.4; 24.2 | P24-AC-1 |
| SEC-04 | Audit | 5.3 (helper); every mutating phase; 21.3 (viewers); 24.3 | AC-OPS-02 |
| REL-01 | Pagination, jobs, backups, migrations | 1.4; 2.2; 11.2; 25.3 | AC-OPS-01 |
| UX-01 | Responsive, states, accessibility, themes | 3.2–3.4; every UI phase; 24.4 | AC-UX-01 |

### 7.7 Data-scope rules (plan.md §4.6)

| Rule | Phase → prompts |
|---|---|
| DS-1 | 5.2, 5.5 |
| DS-2 | 5.3 |
| DS-3 | 5.2; 7.4 (settings); 14.3 and 20.3 (applied) |
| DS-4 | 8.3, 14.3, 16.4, 20.3 |
| DS-5 | 7.2, 22.2 |
| DS-6 | **Deferred §12** (content-editor role arrives with the practice CMS) |

**Unmapped requirements: none.** Every plan.md requirement ID is mapped to a phase, to §12 or §13, or to an owner decision (§14).

---

## 8. Phase map

Context-size estimates are relative to one chat:
- **S:** comfortably under budget.
- **M:** about half of the budget.
- **L:** about 60% of the budget, with no room to add scope.

These are planning guardrails, not token counts.

| # | Phase | Prerequisites | Core deliverables (consumed later by) | Explicitly out of scope | Key risks | Size |
|---|---|---|---|---|---|---|
| 1 | Repository baseline and monorepo foundation | OQ-17 answered | pnpm workspace, `apps/web` (Next 16), `apps/worker`, `packages/{config,db,core,integrations}`, env loader, Docker Compose, Vitest, Playwright, CI, CLAUDE.md, ADRs (→ all) | Any feature, DB schema | Next 16 conventions; legacy deletion | M |
| 2 | Data architecture core | 1 | Drizzle, migrations, DB roles, core tenancy, student, profile, settings and audit tables, seeds, guarded reset, constraint tests (→ 4–25) | Feature tables owned by later phases | Constraint design; uuid v7 | M |
| 3 | Frontend foundation | 1 | Tokens, theme, component library, DataTable and ListQuery contract, shells (dev gallery only), error and loading states, axe and responsive harness (→ every UI phase) | Real protected routes | Accessibility debt | M |
| 4 | Authentication core | 2, 3 | Better Auth, identity tables, mailer, rate limiter, login, logout, reset, Super Admin bootstrap CLI, TOTP, fresh-auth helper (→ 5, 6, 7) | Activation, authorization | Library API drift | L |
| 5 | Authorization core and route boundaries | 2, 4 | Viewer, grants, branded Scope, policies, field registry, projectors, `action()`, audit helper, DAL boundary lint, `proxy.ts`, CSP and headers, zone guards, public landing and campus pages, `/practice` placeholder, AUTHZ matrix harness (→ all data phases) | Feature data screens | Getting the boundary right | L |
| 6 | Student activation and session management | 5 | Roster activation (domain allowlist, token, roll-number check), session list and revocation, member home shell (→ 10) | Onboarding | Email deliverability (dev: Mailpit) | M |
| 7 | HQ structure and admin management | 5 | Campus, session, batch, section and year-map CRUD; admin assignment and revocation; staff invites; global settings (→ 8+) | Privacy field editor (20), audit viewer (21) | Grant constraints | M |
| 8 | Student records and CSV export framework | 7 | Campus and HQ student lists, CRUD, deactivate, transfer, student detail page; `ListDefinition` and streaming CSV export (→ every list) | Import | Scope leaks in lists | M |
| 9 | Student CSV import | 8 | Import pipeline (dry run, confirm, report), bulk activation emails (→ 15) | Academic import (15) | Partial-apply bugs | M |
| 10 | Onboarding gate and profile editing | 6, 8 | Normalisers, external accounts, onboarding wizard, profile gate, Edit Profile, sharing opt-ins (→ 11–14, 20) | GitHub OAuth (12), directory (20) | URL edge cases | M |
| 11 | Integration framework, worker and Codeforces | 10 | pg-boss worker, job conventions, `/hq/jobs`, adapter interface, HTTP client, sync state, metrics tables, Codeforces adapter (→ 12, 14, 16) | GitHub, LeetCode automation | Codeforces rate limits and Cloudflare | M |
| 12 | GitHub integration and Open Source Tracker | 11; GitHub credentials | OAuth ownership, PR sync, OSS policy, contributions, OSS UI (→ 16, 20) | Readiness math | API limits; credentials | L |
| 13 | Work items, verification queue and notifications | 8, 10 | Work-item schema and state machine, My Work, verification queue, notifications (→ 14, 16, 20) | Impact preview (16) | State-machine bugs | L |
| 14 | Manual platform stats and programming leaderboards | 11, 13 | Manual stats and verification, three leaderboards, history capture, Coding tab, exports (→ 16, 20) | Automated LeetCode and CodeChef | Fairness of manual data | M |
| 15 | Academic records and assessment scores | 7, 9 | Academic schema, HQ marks grid, academic import, assessment types, entry and import, academic summary tab (→ 16) | Readiness math | Permission tiering | L |
| 16 | Readiness engine, configuration and ranks | 12–15 | Pure scoring engine plus golden tests, config versions and UI, recompute jobs, ranks, impact preview (→ 17, 21, 22) | Dashboard UI | Formula fidelity | L |
| 17 | Student dashboard and quarterly snapshots | 16 | Overview, readiness page, snapshots (create, browse, compare, export), deltas, readiness tab (→ 21, 22) | Reports | Snapshot immutability | M |
| 18 | Opportunities (manual) | 5, 7 | Opportunity schema, CRUD, targeting, student portal, filters, bookmarks, lifecycle job, exports (→ 21, 22) | Automated ingestion (§13) | Filter correctness | M |
| 19 | Events, clubs, public events and landing cards | 7 | Events, clubs, membership, public `/events`, landing cards (→ 21) | Promo carousel (§12) | Public/private leakage | S–M |
| 20 | Student directory and profile view | 10–14, 5 | HQ privacy field editor, directory, profile page and modal (→ 21) | — | Field leakage | M |
| 21 | Campus Admin overview, follow-up, team and activity | 8–20 | `/admin` overview, follow-up list, team page, activity and audit viewers (→ 22) | Cross-campus | Aggregate correctness | M |
| 22 | HQ overview, comparison and reports | 21 | `/hq` overview, comparisons, reports 1–9 (→ 23) | — | Aggregate privacy | M |
| 23 | PDF exports and export completion | 8, 21, 22 | PDF pipeline, export jobs, every list exportable, re-auth, own-data export (→ 25) | — | PDF layout and performance | M |
| 24 | Security, privacy, performance and accessibility hardening | 1–23 | AUTHZ coverage at 100%, IDOR suite, crawler, CSP review, retention and purge, audit integrity, RLS decision, k6, accessibility and responsive audit (→ 25) | New features | Late discoveries | L |
| 25 | Release readiness and final system acceptance | 24; hosting and email owner inputs | Production build and config, observability, CI/CD and migration step, backup and restore runbook and drill, legacy redirects, final legal text, final acceptance matrix run | Deploying without owner approval | External setup | M |

---

## 9. Phase prompts

**How to use this section**

- Copy each prompt exactly, everything inside its `text` block.
- Prompts reference plan.md sections by number (`plan.md §x`).
- Every prompt inherits §0 (rules G1–G16, the protocol, the standard checks and the report format).

---

### Phase 1: Repository baseline and monorepo foundation

| | |
|---|---|
| **Purpose** | Turn the empty working tree into a runnable, tested pnpm monorepo that follows plan.md §7.4. No features yet. |
| **Prerequisites** | The owner answers **OQ-17**: was the uncommitted deletion of the legacy files intentional? Recommended: build the new monorepo at the repo root and leave the legacy code recoverable from commit `9b79ad9`. |
| **Scope** | Workspace, tooling, the Next 16 web shell, a worker skeleton, package skeletons, typed env loading, Docker Compose (Postgres and Mailpit), Vitest, Playwright, CI, CLAUDE.md, ADRs 0001–0005, the status files. |
| **Out of scope** | DB schema, auth, any feature UI, restoring or deleting legacy files, commits. |
| **Plan refs** | plan.md §2, §7, §8.4, §16 (Phase 1), §18 |
| **Size** | M |

**Deliverables** (consumed by every later phase):
- root `package.json` with scripts;
- `pnpm-workspace.yaml`;
- `apps/web`, `apps/worker`;
- `packages/config`, `packages/db`, `packages/core`, `packages/integrations`;
- `docker-compose.yml`, `.env.example`;
- `vitest` and `playwright` configs;
- `.github/workflows/ci.yml`;
- `CLAUDE.md`, `docs/adr/0001–0005`;
- `IMPLEMENTATION_STATUS.md`, `PHASE_HANDOFF.md`.

**Acceptance criteria:**

| ID | Criterion |
|---|---|
| P1-AC-1 | `pnpm install` succeeds. `pnpm-lock.yaml` exists, `packageManager` is pinned, and `engines.node` is ≥ 20.9. |
| P1-AC-2 | CHECKS pass. At least one real unit test exists (the env loader). |
| P1-AC-3 | `docker compose up -d` gives a healthy Postgres and Mailpit. `.env.example` documents every variable, with no secret values. |
| P1-AC-4 | `pnpm dev` serves `/` (an honest "under construction" page) and `/api/health` (200 JSON). The worker starts and stops cleanly on SIGTERM. |
| P1-AC-5 | `pnpm e2e` smoke passes at desktop and at 390 px. |
| P1-AC-6 | The CI workflow runs the same CHECKS. It is validated locally (e.g. `actionlint` if available) but not pushed. |
| P1-AC-7 | `CLAUDE.md` and ADRs 0001–0005 exist. The status files are updated. No legacy file was restored. No secrets are committed. |

**Owner inputs:** OQ-17 (at Prompt 1.1).

#### Prompt 1.1: Kickoff and repository baseline verification

```text
[Phase 1 · Prompt 1.1 — KICKOFF] Repository baseline and monorepo foundation
Follow prompts.md §0. This is the first phase: do NOT assume any earlier implementation exists. Do not edit or create files in this prompt.
1. Read in full: prompts.md §0–§6 and the Phase 1 section; plan.md §2 (repository audit), §7 (stack), §7.4 (workspace layout and commands), §8.4, §16 Phase 1, §18.
2. Inspect the baseline: `git status`, `git log --oneline -5`, `ls -la`. Confirm: 84 legacy files deleted in the working tree (uncommitted); `.gitignore` present; `plan.md`, `prompts.md`, `IMPLEMENTATION_STATUS.md` untracked. Report any difference.
3. Check the toolchain: `node --version` (need ≥ 20.9), `pnpm --version`, `docker --version`, `docker compose version`. Look up the current Next.js 16 release with `pnpm view next@16 version` and the current React 19 release. Report the versions you intend to pin.
4. Read the legacy theme tokens for later reuse (read-only): `git show 9b79ad9:client/src/app/globals.css`.
5. Ask the owner OQ-17 explicitly: "84 legacy files are deleted but not committed. Proceed with building the new monorepo at the repo root, leaving the legacy code recoverable from commit 9b79ad9 (recommended)? Or restore the legacy files first?" Do not restore, delete or commit anything yourself.
6. Restate the Phase 1 scope, acceptance criteria P1-AC-1…7, out-of-scope items, and the files you will create.
Report in §0.4 format.
Completion gate: do not start Prompt 1.2 until the owner has answered OQ-17 and the toolchain meets the requirements. If Node < 20.9, pnpm or Docker is missing, report BLOCKED with the exact install step the owner must perform.
```

#### Prompt 1.2: Workspace, tooling and conventions

```text
[Phase 1 · Prompt 1.2] Workspace, tooling and conventions
Follow prompts.md §0.
Precheck (G1): Prompt 1.1 reported READY and the owner answered OQ-17 with "proceed".
Read: plan.md §7.2 (rows: Language, Package manager, Repo shape, Testing), §7.4.
Objective: create the pnpm workspace skeleton and shared tooling. No app code yet.
Implement:
1. Root `package.json`: `private: true`; `packageManager: "pnpm@<installed version>"`; `engines.node: ">=20.9"`; scripts `dev`, `build`, `lint`, `typecheck`, `test`, `test:watch`, `e2e`, `format`, `format:check` (later phases add db:* and test:authz). Scripts fan out with `pnpm -r` or filters. Do not add Turborepo unless justified (G10).
2. `pnpm-workspace.yaml` covering `apps/*` and `packages/*`. Set pnpm build-script allowlisting (e.g. `onlyBuiltDependencies`) according to the installed pnpm version's docs.
3. `packages/config`: a shared `tsconfig.base.json` (strict, `noUncheckedIndexedAccess`, ES2022, bundler resolution where appropriate), an ESLint flat config (TypeScript plus import rules; Next rules are added in 1.3), and a Prettier config. Root `.editorconfig` and `.nvmrc` (match the installed Node major).
4. Extend `.gitignore`: keep the existing entries; add `coverage/`, `playwright-report/`, `test-results/`, `.env*` except `.env.example`, `*.tsbuildinfo`, `.pnpm-store/`.
5. A root `README.md` with prerequisites and the commands from plan.md §7.4. Mark commands that later phases will add.
Tests: none yet. `pnpm install`, `pnpm format:check` and `pnpm lint` must run cleanly on the empty workspace.
Run: `pnpm install`, `pnpm format:check`, `pnpm lint`, `pnpm typecheck` (may be a no-op that still exits 0).
Report in §0.4 format, including every dependency added, with its justification (G10).
Completion gate: do not continue to Prompt 1.3 until `pnpm install` succeeds with a lockfile and the lint, format and typecheck commands exit 0.
```

#### Prompt 1.3: Web app, worker, package skeletons and typed env

```text
[Phase 1 · Prompt 1.3] Web app, worker, package skeletons and typed environment
Follow prompts.md §0.
Precheck (G1): Prompt 1.2 deliverables exist (workspace, configs, lockfile). Re-run `pnpm lint` and confirm it passes.
Read: plan.md §7.2, §7.4, §8.2; then the Next.js 16 docs in `node_modules/next/dist/docs/` after installing (App Router, project structure, `proxy.ts`, environment variables, route handlers).
Objective: a runnable Next 16 app shell and worker with typed env, and no features.
Implement:
1. `apps/web`: Next.js 16 (App Router, TypeScript, Tailwind v4, `src/` directory), pinned to the version reported in 1.1. Port the legacy CSS variable tokens from `git show 9b79ad9:client/src/app/globals.css` into `src/app/globals.css` (light plus `.dark`, `@theme inline`). Root layout with metadata. The `/` page is an honest "Campus MSOT: under construction" page: no fake features, no student data. Add `GET /api/health`, returning `{ status: "ok", version, time }`. Extend the shared ESLint config with Next rules.
2. `apps/worker`: a TypeScript entry point (run with `tsx` in dev, compiled for production) that logs a structured "worker idle" heartbeat. Handle SIGTERM and SIGINT for graceful shutdown. No pg-boss yet (Phase 11).
3. `packages/db`, `packages/core`, `packages/integrations`: package.json, tsconfig and a `src/index.ts` with only the exports that genuinely exist. No placeholder business logic. UI components live in `apps/web/src/components/ui` (plan.md §7.4 allows this; record the decision in ADR-0001 in 1.4).
4. `packages/config/env`: Zod-validated env loaders with separate `serverEnv` and `publicEnv` schemas. The process fails fast with a readable error listing missing variable *names* only. Initial variables: `NODE_ENV`, `APP_BASE_URL`, `DATABASE_URL`, `DATABASE_URL_MIGRATOR`, `TEST_DATABASE_URL`, `LOG_LEVEL`, `ENABLE_DEV_ROUTES`, `CRON_TIMEZONE` (default `Asia/Kolkata`). Variables that are optional in dev are marked as such.
5. Structured logging helper (pino) in `packages/core/log`, with redaction of `password`, `token`, `secret`, `authorization` and `cookie` keys.
Tests: unit tests for the env loader (valid, missing, invalid) and for log redaction.
Run: CHECKS. Also `pnpm dev`: curl `/` and `/api/health`, then stop it. Then the worker: start it, send SIGTERM, confirm a clean exit.
Report in §0.4 format, including the exact Next/React versions installed and the Next 16 docs pages you read.
Completion gate: do not continue to Prompt 1.4 until CHECKS pass and both curl calls and the worker shutdown behave as specified.
```

#### Prompt 1.4: Local infrastructure, test harness, CI and docs

```text
[Phase 1 · Prompt 1.4] Local infrastructure, test harness, CI and documentation
Follow prompts.md §0.
Precheck (G1): Prompt 1.3 deliverables run: `pnpm build` passes and `/api/health` returns 200 in dev.
Read: plan.md §8.4 (environments, CI/CD), §17.1, §18.
Objective: reproducible local services, test runners, CI and project docs.
Implement:
1. `docker-compose.yml` with:
   • `db`: PostgreSQL 16 or 17 with a healthcheck and a named volume. Port 5432 is overridable through env.
   • `mailpit`: SMTP 1025, UI/API 8025.
   No production secrets. Credentials are read from a local `.env` with dev-only defaults documented in `.env.example`.
2. `.env.example` listing every Phase 1 variable plus the reserved names later phases will use, each marked with the phase that needs it: `BETTER_AUTH_SECRET`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`, `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`, `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_INSTALLATION_ID`, `GITHUB_SYNC_TOKEN`, `SENTRY_DSN`. No values for secrets.
3. Vitest: per-package configs or a workspace config. `pnpm test` runs every unit test; integration tests (from Phase 2) are tagged or kept in separate folders.
4. Playwright: projects `desktop-chromium` and `mobile-390` (viewport 390×844). The web server is started automatically. Smoke test: `/` renders its heading; `/api/health` returns ok.
5. `.github/workflows/ci.yml`: pnpm setup, cache, install (`--frozen-lockfile`), CHECKS, and a Postgres service container (ready for Phase 2). E2E runs in a separate job. Validate the syntax locally if a tool is available. Do not push.
6. `CLAUDE.md` (root): the stack, the commands, the phase workflow ("one phase per chat; read prompts.md §0 first"), the Next 16 docs warning, and rules G3, G6, G11, G13 and G15 in brief.
7. `docs/adr/`: 0001 stack and monorepo (including the UI-components location), 0002 PostgreSQL + Drizzle, 0003 Better Auth and DB sessions, 0004 pg-boss worker, 0005 integration policy (official APIs only; LeetCode and CodeChef manual by default; OQ-06). Each ADR is one page: context, decision, alternatives, consequences.
Tests: Playwright smoke at both viewports.
Run: `docker compose up -d` (check both services are healthy with `docker compose ps`), CHECKS, `pnpm e2e`.
Report in §0.4 format.
Completion gate: do not continue to Prompt 1.5 until services are healthy, CHECKS and E2E pass, and no file contains a secret value.
```

#### Prompt 1.5: Final audit, repair and handoff

```text
[Phase 1 · Prompt 1.5 — FINAL AUDIT, REPAIR & HANDOFF] Repository baseline and monorepo foundation
Follow prompts.md §0. This is the mandatory phase audit: verify and repair, do not just summarise.
A1 Re-read the Phase 1 section of prompts.md (scope, P1-AC-1…7) and plan.md §7.4, §16 Phase 1.
A2 Inspect every changed and untracked file: `git status`, `git diff --stat`, and a listing of new files. Confirm no legacy file was restored or modified.
A3 Verify Prompts 1.2–1.4 with evidence (files exist, scripts work).
A4 Run on a clean state: `pnpm install --frozen-lockfile`, `docker compose up -d`, CHECKS, `pnpm e2e`.
A5 Trace flows: fresh clone → install → compose up → dev → `/` and `/api/health`; worker start → SIGTERM → clean exit.
A6 Access: none yet (no auth). Confirm no route exposes data and `/api/health` reveals no secrets or env values.
A7 Scan for TODO/FIXME/placeholder text, mock data, dead links, non-functional UI and unsafe defaults: `rg -n "TODO|FIXME|XXX|lorem|mock" apps packages`.
A8 Fix in-scope defects and re-run the affected checks.
A9 Confirm nothing from later phases or deferred scope was started (no schema, auth, practice features or ingestion).
A10 Secrets: `.env` is ignored; `.env.example` has no secret values; `git status` shows no `.env`.
A11 Create `IMPLEMENTATION_STATUS.md` (or update it if it exists): the Phase 1 entry with all §0.6 fields, plus the phase list table.
A12 Write `PHASE_HANDOFF.md`: repo state, the versions pinned, decisions (UI-components location, Postgres version), commands to resume, warnings for Phase 2.
A13 Confirm only intended files changed. No commits, pushes or deploys.
Gate: PASS only if P1-AC-1…7 are all met and every check passes. Otherwise BLOCKED (state the exact owner input needed) or NOT PASS (smallest remediation list).
If PASS, end with exactly: "PHASE 1 PASSED — you may start Phase 2 in a new Claude Code chat using its Phase Kickoff prompt."
```

---

### Phase 2: Data architecture core

| | |
|---|---|
| **Purpose** | The PostgreSQL foundation: tooling, DB roles, the core tenancy, student, profile, settings and audit tables, seeds, a guarded reset, and integration tests. |
| **Prerequisites** | Phase 1 PASS; Docker Postgres healthy. |
| **Scope** | plan.md §9.1, §9.3, and §9.4 for `student`, `enrolment`, `student_profile` and `field_visibility_override` (**without** `user_id`, which Phase 4 adds); §9.5 `external_account` only; §9.11 `audit_log`; `system_setting`; `allowed_email_domain`; §9.12. |
| **Out of scope** | Better Auth tables, `role_assignment`, tokens (Phase 4); every feature table owned by a later phase (each phase adds its own migrations). |
| **Size** | M |

**Acceptance criteria:**

| ID | Criterion |
|---|---|
| P2-AC-1 | `pnpm db:reset:local && pnpm db:migrate` succeeds on an empty DB. Migrations are reviewable SQL files. A rollback and recovery note exists. |
| P2-AC-2 | Tables, constraints and indexes match plan.md §9.3–§9.5 for the in-scope tables. `campus` gains a `description` column (needed by `/campuses/[slug]`). |
| P2-AC-3 | Integration tests prove each constraint: unique `(campus_id, roll_no)`; a partial unique allowing one active enrolment per student; enrolment batch and section belong to the student's campus (trigger); `external_account` partial uniques; `audit_log` UPDATE and DELETE are denied to the runtime role. |
| P2-AC-4 | `seed:dev` is idempotent and creates only `DEMO` data with `.test` emails. `seed:prod-bootstrap` creates settings defaults only, and never users or students. |
| P2-AC-5 | `db:reset:local` refuses any non-local host or a DB name that does not end in `_dev` or `_test` (tested). |
| P2-AC-6 | CHECKS and DB-CHECKS pass. |

#### Prompt 2.1: Kickoff

```text
[Phase 2 · Prompt 2.1 — KICKOFF] Data architecture core
Follow prompts.md §0. Fresh chat: reload all context from files. Do not edit code in this prompt.
1. Read in full: prompts.md §0, §3 and the Phase 2 section; IMPLEMENTATION_STATUS.md; PHASE_HANDOFF.md; plan.md §7.3, §9.1, §9.3, §9.4, §9.5 (external_account), §9.11 (audit_log), §9.12, §4.6.
2. Run `git status` and `git diff --stat`, and compare with the handoff.
3. Verify Phase 1 really passed: the status file says PASS, and you re-run `docker compose up -d`, CHECKS and `pnpm e2e`. Spot-check that `packages/db` exists, the env loader tests pass, and `/api/health` works.
4. Prerequisites: Postgres healthy; `DATABASE_URL`, `DATABASE_URL_MIGRATOR` and `TEST_DATABASE_URL` are documented. No owner inputs are needed this phase.
5. Restate the scope, P2-AC-1…6, out-of-scope items (tables owned by later phases), and the files likely to change (`packages/db/**`, `docker/`, scripts).
Report in §0.4 format.
Completion gate: proceed to 2.2 only if Phase 1 is verified PASS by re-run evidence. Otherwise stop and report.
```

#### Prompt 2.2: Database tooling, roles and test harness

```text
[Phase 2 · Prompt 2.2] Database tooling, roles and test harness
Follow prompts.md §0.
Precheck (G1): 2.1 READY; Postgres healthy.
Read: plan.md §7.2 (Database, ORM rows), §9.1, §9.12; ADR-0002; the Drizzle ORM and drizzle-kit docs for the versions you install.
Implement:
1. `packages/db`: `drizzle-orm`, `drizzle-kit`, and the `pg` driver (chosen because pg-boss also uses `pg`; justify per G10). Use two pools: a runtime pool (`DATABASE_URL`, role `campus_app`) and a migrator connection (`DATABASE_URL_MIGRATOR`, role `campus_owner`).
2. A Docker init script (`docker/postgres/init/*.sql`) that creates the roles `campus_owner` and `campus_app` and the databases `campus_msot_dev` and `campus_msot_test`. Development-only passwords come from env with documented dev defaults, never production values.
3. Scripts: `db:generate` (drizzle-kit generate to SQL), `db:migrate` (runs as the migrator), `db:reset:local` (guarded: refuses unless the host is localhost, 127.0.0.1 or the compose service name, AND the DB name ends in `_dev` or `_test`; drops and recreates the schema only), `db:seed:dev`, `db:seed:prod-bootstrap` (entry points; the content arrives in 2.4).
4. The first migration enables `citext` and `pg_trgm`, and grants default privileges so that `campus_app` gets the DML it needs on future tables.
5. UUID v7: choose an app-side generator library (justify it) or native support if the chosen Postgres version provides it. Expose `newId()`.
6. Integration test harness: tests run against `TEST_DATABASE_URL`. A global setup migrates once. A per-test helper isolates state (transaction rollback, or truncation restricted to the `_test` database). It lives under `packages/db/test/`.
Tests: `db:reset:local` guard tests (rejects a remote host and a wrong DB name); a harness smoke test (connect, migrate, query).
Run: CHECKS, DB-CHECKS.
Report in §0.4 format, with the migration rollback and recovery note.
Completion gate: do not continue to 2.3 until migrations apply on a fresh DB, the guard tests pass, and the runtime role cannot run DDL.
```

#### Prompt 2.3: Core schema v1

```text
[Phase 2 · Prompt 2.3] Core schema v1 (tenancy, students, profiles, settings, audit)
Follow prompts.md §0.
Precheck (G1): 2.2 deliverables pass (fresh migrate works; harness smoke test passes).
Read: plan.md §9.1 conventions; §9.3 (campus, academic_session, program, batch, section, batch_session_year, allowed_email_domain, system_setting); §9.4 (student WITHOUT user_id, enrolment, student_profile, field_visibility_override); §9.5 (external_account row only); §9.11 (audit_log).
Implement the Drizzle schema and generated SQL migration, exactly as plan.md specifies, including:
• `campus` with an added `description text`, plus a status enum. Slug `citext UNIQUE`, checked against `^[a-z0-9-]{2,40}$`.
• `academic_session`: partial unique on `is_current`.
• `batch`: `UNIQUE(campus_id, program_id, start_year)`.
• `section`: `UNIQUE(batch_id, code)`.
• `batch_session_year`: PK `(batch_id, session_id)`; `year_of_study` between 1 and 6.
• `student`: `UNIQUE(campus_id, roll_no)`, `UNIQUE(official_email)`, status enum (invited/active/inactive/graduated/transferred).
• `enrolment`: a partial `UNIQUE(student_id) WHERE is_active`, plus a trigger that rejects a batch or section outside the student's campus.
• `student_profile`: the length limits from plan.md §11.2 as CHECK constraints where practical.
• `external_account`: partial uniques on `(platform, handle_normalized)` and `(student_id, platform)` WHERE active.
• `allowed_email_domain`: `UNIQUE(domain, kind)`.
• `system_setting`: PK `key`.
• `audit_log`: grant only INSERT and SELECT to `campus_app`; REVOKE UPDATE and DELETE.
Every timestamp is `timestamptz`. Every campus-owned table has an indexed `campus_id`.
Also add `packages/core/settings`: a typed registry of setting keys, each with a Zod schema and a default, plus `getSetting` and `setSetting` (internal; the authz wrapper comes in Phase 5). Include the keys from plan.md §20 "Configuration values" whose consumers exist in the current scope.
Tests: integration tests for every constraint and trigger listed in P2-AC-3, plus enum and CHECK violations.
Run: CHECKS, DB-CHECKS.
Report in §0.4 format, with a table list and an index list.
Completion gate: do not continue to 2.4 until every P2-AC-2 and P2-AC-3 test passes on a freshly reset DB.
```

#### Prompt 2.4: Seeds and internal data helpers

```text
[Phase 2 · Prompt 2.4] Seeds (dev and prod-bootstrap) and internal data helpers
Follow prompts.md §0.
Precheck (G1): 2.3 schema migrated; constraint tests pass.
Read: plan.md §9.3 seed defaults, §9.12, §3.2 CR-12; prompts.md G5.
Implement:
1. `seed:dev` (idempotent; upserts by natural keys):
   • campuses `ghaziabad` "Ghaziabad", `bangalore` "Rathinam · Bangalore (confirm)", `jaipur` "Jaipur";
   • session 2026-27 marked current;
   • program `BTECH-CSE` labelled DEMO;
   • batches: 2026–2030 (Year 1) and 2025–2029 (Year 2) for Ghaziabad and Bangalore; 2026–2030 (Year 1) for Jaipur; matching `batch_session_year` rows;
   • sections A and B;
   • 300 DEMO students (60 per batch) with deterministic names `DEMO Student 001…` and emails `demo.student001@students.mirai.test`, partially filled profiles, a few external handles;
   • `allowed_email_domain` row `students.mirai.test` (kind student) and `staff.mirai.test` (kind staff).
   Print a banner stating that the data is DEMO.
2. `seed:prod-bootstrap` (idempotent): settings defaults only. No users, students, domains or campuses.
3. Internal helpers in `packages/db`: `withTransaction`, typed query helpers that **require** an explicit `campusIds` filter for campus-owned tables. These are internal only; Phase 5 wraps them with Scope.
Tests: running seeds twice gives identical counts; prod-bootstrap creates zero rows in `student` and `allowed_email_domain`; the helpers refuse to run without `campusIds`.
Run: CHECKS, DB-CHECKS.
Report in §0.4 format.
Completion gate: do not continue to 2.5 until both seeds are idempotent and pass their tests.
```

#### Prompt 2.5: Final audit, repair and handoff

```text
[Phase 2 · Prompt 2.5 — FINAL AUDIT, REPAIR & HANDOFF] Data architecture core
Follow prompts.md §0. This is the mandatory audit: verify and repair.
A1 Re-read Phase 2 (P2-AC-1…6) and plan.md §9.1, §9.3–§9.5, §9.11, §9.12.
A2 Inspect every file in the phase diff, including generated SQL migrations. Check that column names, types, constraints and indexes match plan.md.
A3 Verify Prompts 2.2–2.4 with evidence.
A4 Run: `docker compose up -d`, DB-CHECKS (fresh reset → migrate → seed:dev), `pnpm db:seed:prod-bootstrap` on a fresh `_test` DB, CHECKS, `pnpm e2e`.
A5 Trace: a fresh developer setup from the README, end to end.
A6 Access: as `campus_app`, try UPDATE and DELETE on `audit_log` and a DDL statement. All must fail.
A7 Scan for TODO, placeholders, hard-coded non-DEMO personal data, and real-looking domains (`rg -n "@" packages/db/seed`).
A8 Fix in-scope defects and re-run checks.
A9 Confirm no later-phase tables (auth, work items, metrics, opportunities, academics) were added.
A10 Secrets: only dev defaults; no production credentials.
A11 Update IMPLEMENTATION_STATUS.md (Phase 2 entry, all §0.6 fields).
A12 Update PHASE_HANDOFF.md: schema summary, DB roles, test harness usage, warnings (for example, `student.user_id` arrives in Phase 4).
A13 Only intended changes. No commits.
Gate: PASS only if P2-AC-1…6 are all met. Otherwise BLOCKED or NOT PASS, with the smallest remediation list.
If PASS, end with exactly: "PHASE 2 PASSED — you may start Phase 3 in a new Claude Code chat using its Phase Kickoff prompt."
```

---

### Phase 3: Frontend foundation (design system and shells)

| | |
|---|---|
| **Purpose** | The reusable UI foundation that every later UI phase consumes. |
| **Prerequisites** | Phase 1 PASS (Phase 2 PASS is expected, because phases run in order). |
| **Scope** | plan.md §15.1–§15.4: tokens, theme, components, the DataTable and `ListQuery` contract, shells, states, the accessibility and responsive harness. |
| **Out of scope** | Real protected routes, auth, data fetching from feature tables, practice-specific components (CodeEditor, DiagramViewer, Countdown are deferred to §12), ScoreRing and AreaBar (Phase 17). |
| **Size** | M |

**Acceptance criteria:**

| ID | Criterion |
|---|---|
| P3-AC-1 | Tokens exist for light and dark, including semantic status (success, warning, danger, info), readiness category and data-state tokens. A test verifies contrast: text ≥ 4.5:1, UI elements ≥ 3:1. |
| P3-AC-2 | Every component in Prompt 3.3 exists, with unit tests that include keyboard behaviour (dialog focus trap and restore, tabs, menus). |
| P3-AC-3 | DataTable: server pagination, sorting and column visibility, plus a stacked-card mode below 640 px. The `ListQuery` ↔ URL search-params round-trip is tested. |
| P3-AC-4 | Public, Member, Admin and HQ shells exist and render **only** in the `/dev/*` gallery. `/dev/*` returns 404 in a production build (tested). |
| P3-AC-5 | axe finds no serious or critical violations on the gallery pages. Playwright screenshots exist at 390, 768, 1024 and 1440 px. |
| P3-AC-6 | CHECKS and E2E pass. |

#### Prompt 3.1: Kickoff

```text
[Phase 3 · Prompt 3.1 — KICKOFF] Frontend foundation
Follow prompts.md §0. Fresh chat. No code edits in this prompt.
1. Read: prompts.md §0 and the Phase 3 section; IMPLEMENTATION_STATUS.md; PHASE_HANDOFF.md; plan.md §15.1–§15.4, §5.1, §7.2 (UI row); the Next 16 docs on layouts, error handling, loading UI and fonts.
2. Run `git status` and compare with the handoff.
3. Verify Phase 2 PASS by re-running DB-CHECKS, CHECKS and `pnpm e2e`. Spot-check the constraint tests and the seed banner.
4. Owner input: OQ-26 (brand assets) is not required. Use the legacy indigo placeholder and record that.
5. Restate the scope, P3-AC-1…6, out-of-scope items (practice components, protected routes), and the files likely to change (`apps/web/src/components/**`, `apps/web/src/app/dev/**`, styles).
Completion gate: proceed only if Phase 2 PASS is verified by re-run evidence.
```

#### Prompt 3.2: Tokens, theme, typography and primitives

```text
[Phase 3 · Prompt 3.2] Design tokens, theme, typography and primitives setup
Follow prompts.md §0.
Precheck (G1): 3.1 READY.
Read: plan.md §15.1, §15.3 (contrast), §15.2.
Implement:
1. Extend the `globals.css` tokens:
   • semantic `success`, `warning`, `danger`, `info` (fg, bg, border);
   • readiness categories `ready`, `almost`, `needs-work`;
   • data states `ok`, `stale`, `failed`, `pending`, `not-linked`;
   • focus ring and surface elevation tokens.
   Map each through `@theme inline`.
2. Typography: Geist or the system stack via `next/font` (per the Next 16 docs), the modular scale from plan.md §15.1, and tabular numerals.
3. A no-flash theme script that sets the class before paint; preference stored in `localStorage`; system default by default. Add a `ThemeToggle` component.
4. Install the Radix primitives needed for 3.3 (dialog, dropdown-menu, tabs, toast, tooltip, visually-hidden), plus `clsx` and `tailwind-merge` for a `cn()` helper. Justify each (G10).
5. A contrast test: a unit test that parses the token values and asserts the required contrast ratios for the defined foreground/background pairs, in both themes.
Run: CHECKS.
Report in §0.4 format.
Completion gate: do not continue to 3.3 until the contrast test passes for both themes and theme switching causes no flash, as checked in the Playwright smoke run.
```

#### Prompt 3.3: Component library

```text
[Phase 3 · Prompt 3.3] Component library (forms, feedback, overlays, navigation)
Follow prompts.md §0.
Precheck (G1): 3.2 tokens and theme work; the contrast test passes.
Read: plan.md §15.1 component list, §15.3, §15.4, §10.5 (malicious links row).
Implement in `apps/web/src/components/ui`:
1. Button (variants, loading state); Input, Textarea, Select, Checkbox and RadioGroup, each with a visible label, a hint and an error linked through `aria-describedby`; FormField; a server-action form pattern using `useActionState` with Zod field errors (no extra form library unless justified).
2. Overlays and navigation: Modal and Drawer (Radix Dialog; focus trap and restore), ConfirmDialog, DropdownMenu, Tabs, Tooltip, Toast.
3. Status and feedback:
   • StatusChip (icon + text + colour, never colour alone);
   • DataStateBadge (states from plan.md §12.6, with relative time and an absolute-time tooltip);
   • StatTile, EmptyState (reason + next action), ErrorState (retry + request ID), PermissionDenied (no data leaked), Skeleton.
4. SafeExternalLink: accepts only `https:` URLs; renders `target="_blank" rel="noopener noreferrer nofollow ugc"`; shows the hostname; refuses `javascript:`, `data:` and credential URLs.
Tests: unit and interaction tests (Testing Library) for each component, including keyboard paths, and SafeExternalLink rejection cases. Run an axe assertion in unit tests where practical.
Run: CHECKS.
Report in §0.4 format.
Completion gate: do not continue to 3.4 until every component has passing tests, including the keyboard and SafeExternalLink cases.
```

#### Prompt 3.4: DataTable, ListQuery contract, shells, states and dev gallery

```text
[Phase 3 · Prompt 3.4] DataTable + ListQuery contract, shells, global states and dev gallery
Follow prompts.md §0.
Precheck (G1): 3.3 components exist with passing tests.
Read: plan.md §14.2 (ListDefinition idea), §15.1, §15.2 (responsive rules), §15.4, §5.1 (zones).
Implement:
1. `packages/core/list`: the `ListQuery` Zod schema (page, pageSize ≤ 100, sort key and direction, typed filters) with `toSearchParams` and `fromSearchParams`. Phase 8 reuses this for the server-side list and export endpoints.
2. DataTable (TanStack Table): server-driven pagination and sorting, column visibility, a sticky header, row actions, an `exportSlot`, and a stacked-card rendering below 640 px. Add FilterBar (desktop panel), FilterDrawer (mobile bottom sheet with applied-filter chips and "Clear all"), and Pagination.
3. Shells:
   • PublicShell: header with "Practice" and "Student Sign In" entries; footer.
   • MemberShell: top bar plus a bottom tab bar under 640 px.
   • AdminShell: sidebar plus a campus badge.
   • HqShell: sidebar plus a campus-selector slot.
   Navigation items come from a config array, so later phases add entries only when their modules exist (no dead links).
4. Global `error.tsx`, `not-found.tsx` and loading patterns per the Next 16 docs.
5. A `/dev/components` and `/dev/shells` gallery that renders every component and shell with sample props labelled "DEV SAMPLE". It is reachable only when `NODE_ENV !== 'production'` AND `ENABLE_DEV_ROUTES=true`; otherwise it calls `notFound()`.
Tests:
• unit tests for the ListQuery round-trip;
• a DataTable test for pagination, sort and card mode;
• Playwright: gallery screenshots at 390, 768, 1024 and 1440 px, and an axe scan (`@axe-core/playwright`) with no serious or critical violations;
• a production-build test that `/dev/components` returns 404.
Run: CHECKS, E2E.
Report in §0.4 format.
Completion gate: do not continue to 3.5 until the axe, responsive and 404-in-production tests pass.
```

#### Prompt 3.5: Final audit, repair and handoff

```text
[Phase 3 · Prompt 3.5 — FINAL AUDIT, REPAIR & HANDOFF] Frontend foundation
Follow prompts.md §0. This is the mandatory audit: verify and repair.
A1 Re-read Phase 3 (P3-AC-1…6) and plan.md §15.1–§15.4.
A2 Inspect every file in the diff.
A3 Verify Prompts 3.2–3.4 with evidence.
A4 Run CHECKS and E2E, including a production build plus the `/dev` 404 test.
A5 Trace: keyboard-only navigation through the gallery (dialog open, trap and close; tabs; menu; form errors announced); a theme toggle with no flash; mobile card mode.
A6 Access: `/dev/*` is unavailable in production; no shell is mounted on the real `/app`, `/admin` or `/hq` routes yet.
A7 Scan for TODO, placeholder copy outside the dev gallery, colour-only status, and missing labels.
A8 Fix and re-run.
A9 Confirm no practice components or protected routes were added.
A10 No secrets.
A11 Update IMPLEMENTATION_STATUS.md (Phase 3).
A12 Update PHASE_HANDOFF.md: the component inventory and import paths, the ListQuery contract, the nav-config convention.
A13 Only intended changes. No commits.
Gate: PASS only if P3-AC-1…6 are all met.
If PASS, end with exactly: "PHASE 3 PASSED — you may start Phase 4 in a new Claude Code chat using its Phase Kickoff prompt."
```

---

### Phase 4: Authentication core

| | |
|---|---|
| **Purpose** | Secure identity: Better Auth with DB sessions, a mailer, rate limiting, login, logout, password reset, Super Admin bootstrap, TOTP, and fresh re-authentication. |
| **Prerequisites** | Phases 2 and 3 PASS. |
| **Scope** | plan.md §10.1 (all items except roster activation, which is Phase 6, and staff invites, which are Phase 7); §9.4 identity tables (`user`, `session`, `account`, `verification`, two-factor tables, `role_assignment`, `activation_token` with a `purpose` column, `student.user_id`). |
| **Out of scope** | Authorization layer (Phase 5), activation (Phase 6), staff invites (Phase 7), SSO (conditional, OQ-02c). |
| **Size** | L |

**Acceptance criteria:**

| ID | Criterion |
|---|---|
| P4-AC-1 | Better Auth is mounted at `/api/auth/*`. **Public sign-up is disabled**: the attempt returns an error and creates no user. |
| P4-AC-2 | Login and logout work end to end with test-created users. Errors are generic. |
| P4-AC-3 | Cookies are HttpOnly and SameSite=Lax. In production they are Secure and use the `__Secure-` prefix. Sessions are DB-backed, with a 7-day rolling expiry. The admin session-limit helper (12 h absolute, 2 h idle) is unit-tested. |
| P4-AC-4 | Password reset: single-use, 30-minute token, generic response, revokes all sessions, sends a notification email (E2E through Mailpit). |
| P4-AC-5 | Rate limits are enforced: login 5 per 15 min per email and 30 per 15 min per IP; reset 3 per hour per email. |
| P4-AC-6 | `pnpm bootstrap:super-admin --email` creates the Super Admin grant, an audit row and a one-time set-password link. The Super Admin must enrol TOTP before any protected access. `requireFreshAuth(15)` works. |
| P4-AC-7 | CHECKS, DB-CHECKS and E2E pass. |

**Owner inputs:** none. `BETTER_AUTH_SECRET` is generated locally by the developer, never committed. Mailpit is used locally.

#### Prompt 4.1: Kickoff

```text
[Phase 4 · Prompt 4.1 — KICKOFF] Authentication core
Follow prompts.md §0. Fresh chat. No code edits in this prompt.
1. Read: prompts.md §0, §3 (D-5, D-6) and the Phase 4 section; IMPLEMENTATION_STATUS.md; PHASE_HANDOFF.md; plan.md §6.2 (context only), §9.4, §10.1, §10.5 (CSRF and secrets rows); ADR-0003.
2. Run `git status` and compare with the handoff.
3. Verify Phases 2 and 3 PASS by re-running DB-CHECKS, CHECKS and E2E. Spot-check the gallery components (Input, Button, FormField) and the seed data.
4. Check the Better Auth version currently available (`pnpm view better-auth version`). Plan to read the docs and types of THAT version for: the Drizzle adapter, email and password, disabling sign-up, sessions and cookies, two-factor, rate limiting, server-side APIs. Never guess option names (G4).
5. Restate the scope, P4-AC-1…7, out-of-scope items, and the files likely to change (`packages/core/auth/**`, `packages/core/mail/**`, `packages/db` schema and migrations, `apps/web/src/app/(public)/login`, password-reset pages, `apps/web/src/app/api/auth/**`, `scripts/bootstrap-super-admin.ts`).
Completion gate: proceed only if Phases 2 and 3 are verified PASS.
```

#### Prompt 4.2: Better Auth and identity schema

```text
[Phase 4 · Prompt 4.2] Better Auth integration and identity schema
Follow prompts.md §0.
Precheck (G1): 4.1 READY.
Read: plan.md §9.4 (user/session/account/verification, role_assignment, activation_token, student.user_id), §10.1 items 1–2, §4.2; the installed Better Auth docs and types.
Implement:
1. Install `better-auth` (justify per G10). Configure the server instance in `packages/core/auth` with the Drizzle adapter on Postgres. Generate or define the Better Auth tables per the installed version's documented schema, including the two-factor plugin tables. Mount the handler at `apps/web/src/app/api/auth/[...all]/route.ts` per the Better Auth docs for Next.js.
2. **Disable public sign-up** using the documented option. Write a test that calls the sign-up endpoint and asserts that no user row is created.
3. Password hashing: the Better Auth default (scrypt) or argon2id. Record the decision. Minimum length 10.
4. Sessions and cookies: DB sessions; 7-day rolling expiry; HttpOnly; SameSite=Lax; Secure and the `__Secure-` prefix when `NODE_ENV=production`. Implement and unit-test `enforceAdminSessionLimits(session, grants)` (12 h absolute, 2 h idle). Phase 5 calls it from `getViewer`.
5. A migration adding:
   • `role_assignment`, per plan.md §9.4: CHECK `(role='campus_admin') = (campus_id IS NOT NULL)`; partial unique for one active campus_admin grant per user; partial unique on `(user_id, role)` WHERE `revoked_at IS NULL`; title enum.
   • `activation_token`: `token_hash` unique, `purpose` (student_activation | staff_invite | set_password), `expires_at`, `used_at`, `attempts`, `student_id` or `user_id` nullable as appropriate.
   • `student.user_id` (nullable, unique, FK to user). This is an expand-only change.
6. Session revocation helpers (revoke one, revoke all for a user), used by 4.3 and Phase 6.
Tests:
• sign-up disabled;
• cookie flags in dev and production config;
• role_assignment constraint tests (CHECK, partial uniques);
• the admin session-limits helper.
Run: CHECKS, DB-CHECKS.
Report in §0.4 format, with the Better Auth version and the doc pages relied on.
Completion gate: do not continue to 4.3 until sign-up is proven disabled and all constraint tests pass.
```

#### Prompt 4.3: Mailer, rate limiting, login, logout and password reset

```text
[Phase 4 · Prompt 4.3] Mailer, rate limiter, login/logout and password reset
Follow prompts.md §0.
Precheck (G1): 4.2 deliverables pass (auth mounted, sign-up disabled, migration applied).
Read: plan.md §10.1 items 2, 7, 8; §10.5 (CSRF, brute force); §15.4.
Implement:
1. `packages/core/mail`: a Nodemailer SMTP transport configured from `SMTP_*` and `MAIL_FROM` (Mailpit in dev); plain-text plus HTML templates for password reset and reset notification; a `sendMail` function with structured logging that never logs tokens.
2. `packages/core/ratelimit`: a DB-backed fixed-window limiter (a table plus `consume(key, limit, windowSec)`) that works across instances. Better Auth's own limiter may be used if its documented storage is the DB. Later phases reuse this utility.
3. A `/login` page in the PublicShell, using the Phase 3 form components. Generic error ("Invalid email or password"). Limits: 5 per 15 min per email, 30 per 15 min per IP. A logout action. A safe `next` redirect: only relative, same-origin paths.
4. `/forgot-password` and `/reset-password?token=`: single-use, 30-minute token (stored hashed); generic response; 3 per hour per email. On reset: revoke all sessions and email a notification.
Tests:
• unit tests for the limiter and the `next` sanitiser;
• integration tests for the reset token lifecycle;
• Playwright E2E: login success and failure; logout; the reset flow, reading the email through the Mailpit API (verify Mailpit's API from its docs; do not guess); other sessions invalid after a reset.
Run: CHECKS, DB-CHECKS, E2E.
Report in §0.4 format.
Completion gate: do not continue to 4.4 until the E2E login and reset flows pass and the rate-limit tests pass.
```

#### Prompt 4.4: Super Admin bootstrap, TOTP and fresh re-authentication

```text
[Phase 4 · Prompt 4.4] Super Admin bootstrap CLI, mandatory TOTP and fresh re-auth
Follow prompts.md §0.
Precheck (G1): 4.3 deliverables pass (login, reset and limiter tests green).
Read: plan.md §10.1 items 3, 4, 6; §4.2; §14.3 (audit actions).
Implement:
1. `packages/core/audit`: a `writeAudit({actor, action, entityType, entityId, campusId, before, after, meta, requestId})` primitive (insert-only). Phase 5 wraps it inside `action()`.
2. `pnpm bootstrap:super-admin --email <email>`, a server-side script:
   • refuses if the email already holds an active super_admin grant;
   • creates the user (no password) and the `role_assignment(super_admin)`;
   • writes the audit row `role.assign` with actor `system:bootstrap`;
   • prints to stdout a one-time set-password link (purpose set_password, 30 minutes). The link is never stored in plaintext.
3. Mandatory TOTP for Super Admin, using Better Auth's documented two-factor support: enrolment page `/mfa/setup` and verification page `/mfa/verify`, plus a server function `requireMfaSatisfied(viewerUser)` that Phase 5 guards call. A Super Admin without TOTP may only reach the MFA pages and logout.
4. `requireFreshAuth(maxAgeMin = 15)` and a `/reauth?next=` page (password or TOTP). Later phases use it for sensitive actions (plan.md §10.1 item 3).
Tests:
• an integration test for the CLI (creates grant and audit; refuses duplicates);
• E2E: bootstrap → set password → forced TOTP enrolment → login with TOTP;
• unit tests for `requireFreshAuth`.
Run: CHECKS, DB-CHECKS, E2E.
Report in §0.4 format.
Completion gate: do not continue to 4.5 until the bootstrap-to-TOTP E2E passes and no default credentials exist anywhere (`rg -n "password" scripts packages | review`).
```

#### Prompt 4.5: Final audit, repair and handoff

```text
[Phase 4 · Prompt 4.5 — FINAL AUDIT, REPAIR & HANDOFF] Authentication core
Follow prompts.md §0. This is the mandatory audit: verify and repair.
A1 Re-read Phase 4 (P4-AC-1…7) and plan.md §10.1, §9.4.
A2 Inspect the full diff: auth config, schema, pages, mail, limiter, CLI.
A3 Verify Prompts 4.2–4.4 with evidence.
A4 Run DB-CHECKS, CHECKS and E2E.
A5 Trace: login → logout; forgot → email → reset → sessions revoked; bootstrap → set password → TOTP → login.
A6 Denied paths: a public sign-up attempt; a reused or expired reset token; the 6th login attempt inside the window; a Super Admin reaching anything beyond the MFA pages before enrolling; an unsafe `next=https://evil.example`.
A7 Scan for TODOs, logged tokens or passwords (`rg -n "token|password" --glob '!*.test.*'` and review the log calls), and default credentials.
A8 Fix and re-run.
A9 Confirm no activation, staff-invite or authorization-layer work leaked in.
A10 `BETTER_AUTH_SECRET` and SMTP credentials appear only in `.env` (ignored); `.env.example` is updated with names only.
A11 Update IMPLEMENTATION_STATUS.md (Phase 4).
A12 Update PHASE_HANDOFF.md: auth API surface (helpers and their signatures), cookie and session policy, the MFA flow, warnings.
A13 Only intended changes. No commits.
Gate: PASS only if P4-AC-1…7 are all met.
If PASS, end with exactly: "PHASE 4 PASSED — you may start Phase 5 in a new Claude Code chat using its Phase Kickoff prompt."
```

---

### Phase 5: Authorization core and route boundaries

| | |
|---|---|
| **Purpose** | The single server-side enforcement layer, the public and private route boundary, and the reserved Interview Practice boundary. |
| **Prerequisites** | Phase 4 PASS. |
| **Scope** | plan.md §4.3–§4.6, §5.1–§5.2 (public zone, practice placeholder only), §10.2–§10.5, §17.1 (authorization-matrix layer); ADR-0006. |
| **Out of scope** | Feature screens; legacy redirects (Phase 25); `/events` (Phase 19); the Interview Practice implementation (§12). |
| **Size** | L |

**Acceptance criteria:**

| ID | Criterion |
|---|---|
| P5-AC-1 | `getViewer`, `can`, `scopeFor`, the field registry and `project` are implemented and unit-tested. A type test proves `Scope` cannot be constructed outside the authz module. |
| P5-AC-2 | `apps/web` can reach `packages/db` only through `packages/core/dal`, enforced by both a lint rule and a test. |
| P5-AC-3 | Anonymous requests to `/app`, `/admin` and `/hq` redirect to `/login`. Member APIs return 401 with no data. noindex and `private, no-store` headers are present (AC-PUB-06). |
| P5-AC-4 | Public routes render without login: `/`, `/campuses/[slug]` (public fields only), the `/practice` honest placeholder (no fake controls), reserved practice paths redirecting to `/practice`, and `/about`, `/help`, `/privacy`, `/terms` with a "draft, pending review" banner. ADR-0006 is written. |
| P5-AC-5 | A student is denied `/admin` and `/hq`. A campus admin is denied `/hq`. A Super Admin without TOTP is held at MFA. |
| P5-AC-6 | CSP (nonces) and the security headers are present. Open redirects through `next=` are prevented. |
| P5-AC-7 | `pnpm test:authz` runs the matrix and fails when a registered action or route has no matrix entry. All current entries pass. |
| P5-AC-8 | CHECKS, E2E and AUTHZ pass. |

#### Prompt 5.1: Kickoff

```text
[Phase 5 · Prompt 5.1 — KICKOFF] Authorization core and route boundaries
Follow prompts.md §0. Fresh chat. No code edits in this prompt.
1. Read: prompts.md §0, §3 (D-2, D-3, D-6), §5 and the Phase 5 section; IMPLEMENTATION_STATUS.md; PHASE_HANDOFF.md; plan.md §4.2–§4.6, §5.1, §5.2, §5.6, §10.2–§10.5, §17.1; the Next 16 docs for `proxy.ts`, headers, CSP and nonces, and route groups.
2. Run `git status` and compare with the handoff.
3. Verify Phase 4 PASS by re-running DB-CHECKS, CHECKS and E2E (login, reset, the MFA flow).
4. Restate the scope, P5-AC-1…8, out-of-scope items (feature screens, legacy redirects, the practice implementation), and the files likely to change (`packages/core/authz/**`, `packages/core/dal/**`, `apps/web/src/proxy.ts`, `apps/web/src/app/(public)/**`, zone layouts, `docs/adr/0006-*`, the authz test harness).
Completion gate: proceed only if Phase 4 is verified PASS.
```

#### Prompt 5.2: Viewer, Scope, policies, field registry and projectors

```text
[Phase 5 · Prompt 5.2] Viewer, grants, branded Scope, policies, field registry, projectors
Follow prompts.md §0.
Precheck (G1): 5.1 READY.
Read: plan.md §4.2, §4.3 (the whole matrix), §4.4 (the decision order), §4.5 (field visibility table), §4.6 (DS-1…DS-6), §10.2.
Implement in `packages/core/authz`:
1. `getViewer()`: session → user → active student (campus, active enrolment batch and section, status, `profileComplete`, which is computed from the PROF-01 required fields in plan.md §3.3 and §11.2; the fields arrive in Phase 10, so treat missing data as incomplete) → active grants. It calls `enforceAdminSessionLimits` and `requireMfaSatisfied` from Phase 4.
2. Action and resource registry types. `can(viewer, action, resource)` returns allow or deny with a reason, following the §4.4 order. `scopeFor(viewer, module, intent)` returns a **branded** `Scope` `{campusIds | 'all', batchIds?, ownStudentId?, audience}` and throws when there is no access. The campus comes only from the grant (DS-1). Cohort and cross-campus settings are read from `system_setting` (DS-3).
3. Audiences: `anonymous`, `self`, `members`, `campus_admin_staff`, `campus_admin_student` (President or VP titles), `super_admin`.
4. The field registry: register every field of the existing entities (student, student_profile, external_account, campus) with `maxAudience`, `defaultAudience` and `sensitive`, exactly as plan.md §4.5 says. No field's maximum includes `anonymous`, except public campus fields. `project(row, entity, audience)` returns only allowlisted keys.
5. A typed error model: `Unauthenticated`, `Forbidden`, `NotFound`, `ProfileIncomplete`, `ValidationError`, with mappings to HTTP 401/403/404/409/422.
Tests:
• unit tests for each §4.4 layer;
• DS-1 tampering (a campusId in the input is ignored or rejected);
• projector key allowlists per audience;
• a type-level test (`@ts-expect-error`) that constructing a Scope outside authz fails.
Run: CHECKS.
Report in §0.4 format.
Completion gate: do not continue to 5.3 until every authz unit test passes and the Scope type test proves non-constructibility.
```

#### Prompt 5.3: action() wrapper, audit integration, DAL boundary and URL safety

```text
[Phase 5 · Prompt 5.3] action()/routeHandler() wrappers, audit, DAL boundary, safe URL validation
Follow prompts.md §0.
Precheck (G1): 5.2 deliverables pass.
Read: plan.md §8.2 (boundaries table), §10.2 bullets, §10.5 (CSRF, mass assignment, malicious links, SQL injection), §14.3.
Implement:
1. `action(policy, zodSchema, handler)` for Server Actions, in this order: `getViewer` → `schema.strict().parse` (fields only the server sets are rejected) → `policy(viewer, input)`, which reloads the target with Scope → a DB transaction → `writeAudit` for audited actions → revalidate tags. Every action registers itself in an action registry (key, module, audited flag) that the authz matrix consumes.
2. `routeHandler(policy, schema, handler)` for route handlers. For state-changing methods, require a same-origin Origin or Referer and a JSON content type.
3. `packages/core/dal/`: the ONLY module that `apps/web` may use to reach data. It wraps the Phase 2 helpers and requires a Scope. Add an ESLint `no-restricted-imports` rule forbidding `@campus/db` (or the actual package name) imports from `apps/web`, plus a test that scans the imports.
4. `packages/core/validation/url.ts`: `safeHttpsUrl` (https only, no credentials, ≤ 2048 chars, tracking parameters stripped) for PRIV-06. Assert in a test that no upload route or upload dependency exists.
5. Audit integration: `authz.denied` events are written (rate-limited aggregation) for DS-1 violations.
Tests: wrapper order and failure cases (unauthenticated, forbidden, validation, rollback on error, audit written); Origin check; the import-boundary test; URL validator cases.
Run: CHECKS.
Report in §0.4 format.
Completion gate: do not continue to 5.4 until the boundary lint and test fail on a deliberate violation (then revert it) and every wrapper test passes.
```

#### Prompt 5.4: Route map, proxy, headers, zone guards, public pages and practice boundary

```text
[Phase 5 · Prompt 5.4] proxy.ts, security headers, zone guards, public pages, Interview Practice placeholder
Follow prompts.md §0.
Precheck (G1): 5.3 deliverables pass.
Read: plan.md §5.1, §5.2 (public routes; ONLY the rows that are in scope now), §5.3–§5.5 (zone intent), §10.4, §10.5 (headers); prompts.md §3 D-2/D-3, §12.1; the Next 16 docs for `proxy.ts`, CSP nonces, metadata and robots.
Implement:
1. `apps/web/src/proxy.ts`, for redirects and headers only (no authorization decisions):
   • unauthenticated `/app/**`, `/admin/**` or `/hq/**` → `/login?next=<safe path>`;
   • a request ID header;
   • security headers: HSTS (production), `nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `frame-ancestors 'none'`;
   • a nonce-based CSP following the Next 16 docs.
2. Zone layouts with SERVER guards, using `getViewer` and `can`:
   • `/app` requires an active student; the profile gate applies to everything except `/app/onboarding` and `/app/me/settings`, and returns `ProfileIncomplete`, which redirects to onboarding once Phase 10 lands (until then, to `/app`);
   • `/admin` requires a campus_admin grant;
   • `/hq` requires super_admin with MFA satisfied.
   Each zone home renders an honest minimal page listing only the modules available so far. No dead links.
3. Headers: `X-Robots-Tag: noindex, nofollow` and `Cache-Control: private, no-store` for `/app`, `/admin`, `/hq` and member `/api` responses. Add `robots.txt` and a sitemap containing public routes only.
4. Public pages (PublicShell):
   • `/`: an honest product description, "Student Sign In", "Activate your account", and a "Practice (coming soon)" link; no student data;
   • `/campuses/[slug]`: data from the DB through a projector with public fields only (name, display label, city, state, description); active campuses only;
   • `/about`, `/help`, `/privacy`, `/terms`: structure only, with a visible "Draft, pending owner and legal review (OQ-24)" banner.
5. **Interview Practice boundary (prompts.md §12.1):**
   • `/practice` is a public, honest placeholder: what is planned (free, no login), a status of "Coming in a later milestone", and no fake IDE, contests, results or non-functional controls;
   • the reserved paths `/practice/*`, `/ide`, `/ide/*`, `/mock-tests*`, `/contests*` and `/learn*` redirect (307) to `/practice`;
   • route constants live in `apps/web/src/lib/routes.ts` (`PUBLIC_ROUTES`, `RESERVED_PRACTICE_ROUTES`);
   • write `docs/adr/0006-interview-practice-boundary.md`, covering the reserved routes, the future `(practice)` route group and package, the public-only access rule, and the requirement that future practice code must not weaken the zone guards or import member data.
Tests:
• E2E (anonymous): every public route renders; the reserved paths redirect; `/app`, `/admin` and `/hq` redirect to login; the headers are present; `robots.txt` excludes the private zones;
• E2E (test users created via helpers): a student is denied `/admin` and `/hq`; a campus admin is denied `/hq`; a Super Admin without TOTP is held at MFA;
• unit tests for the `next` sanitiser in the proxy.
Run: CHECKS, E2E.
Report in §0.4 format.
Completion gate: do not continue to 5.5 until every public, denied and redirect E2E passes and `/practice` contains no interactive practice controls.
```

#### Prompt 5.5: Authorization matrix harness and fixtures

```text
[Phase 5 · Prompt 5.5] Authorization matrix harness, role fixtures and tamper helpers
Follow prompts.md §0.
Precheck (G1): 5.4 deliverables pass.
Read: plan.md §10.3 (fixtures and harness), §4.3, §17.1 (authorization-matrix row), §17.2 AC-ROLE-01.
Implement:
1. Test fixtures (integration DB): campuses G and J; users `stuG1`, `stuG2` (same batch), `stuG3` (another batch), `stuJ1`, `caG` (staff title), `presG` (student plus President of G), `caJ`, `sa` (with TOTP), plus `anon`. The `editor` fixture is deferred with the practice CMS (DS-6, prompts.md §12).
2. `authz.matrix.ts`: data rows `{key (action or route), fixture → expected allow | deny | 404}`, plus `forbiddenKeys` per audience for read endpoints.
3. A generated test runner (`pnpm test:authz`):
   • iterates the action registry and the route manifest;
   • fails if any registered action or route has no matrix row;
   • executes each row and asserts the payload contains no forbidden keys;
   • provides `tamper()` helpers that rewrite `campusId`, `studentId` and other IDs in path, query and body, for later phases.
4. Rows for every zone route and every action that exists so far (Phase 4 auth actions and the Phase 5 zones and public routes).
Tests: the matrix runner itself, plus a deliberate missing-row failure (then revert it).
Run: CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 5.6 until `pnpm test:authz` passes and demonstrably fails on a missing row.
```

#### Prompt 5.6: Final audit, repair and handoff

```text
[Phase 5 · Prompt 5.6 — FINAL AUDIT, REPAIR & HANDOFF] Authorization core and route boundaries
Follow prompts.md §0. This is the mandatory audit: verify and repair.
A1 Re-read Phase 5 (P5-AC-1…8), prompts.md §3 D-2/D-3, §12.1, and plan.md §4.3–§4.6, §10.2–§10.5.
A2 Inspect the full diff.
A3 Verify Prompts 5.2–5.5 with evidence.
A4 Run CHECKS, E2E and AUTHZ.
A5 Trace: anonymous browsing of public pages; login as each fixture → the correct zone home; a Super Admin without TOTP held at MFA.
A6 Allowed and denied: every zone for every fixture; a campusId tamper on a campus-scoped read and a list; anonymous calls to a member API → 401 with an empty body; `next=` open-redirect attempts.
A7 Scan: `/practice` and the reserved routes contain no fake practice features; no TODOs in the guards; no data access from `apps/web` outside the DAL.
A8 Fix and re-run.
A9 Confirm nothing from the Interview Practice implementation, `/events` or the legacy redirects was added early.
A10 No secrets. The CSP has no `unsafe-inline` for scripts.
A11 Update IMPLEMENTATION_STATUS.md (Phase 5).
A12 Update PHASE_HANDOFF.md: how to add an action (registry, matrix row, projector fields), the route zones, the public route list, ADR-0006.
A13 Only intended changes. No commits.
Gate: PASS only if P5-AC-1…8 are all met.
If PASS, end with exactly: "PHASE 5 PASSED — you may start Phase 6 in a new Claude Code chat using its Phase Kickoff prompt."
```

---

### Phase 6: Student activation and session management

| | |
|---|---|
| **Purpose** | Real students enter only through roster activation on an allowed domain. Users can manage their sessions. |
| **Prerequisites** | Phase 5 PASS. |
| **Scope** | plan.md §6.2, §10.1 items 1, 2, 8, §4.6; AUTH-01…03, AUTH-05; AC-AUTH-01, 02, 06 (roll-number part), 07. |
| **Out of scope** | Onboarding fields (Phase 10), staff invites (Phase 7), SSO (conditional), the domain-management UI (Phase 7). |
| **Size** | M |

**Acceptance criteria:**

| ID | Criterion |
|---|---|
| P6-AC-1 | A non-allowed domain gets the generic message, and no email or account is created (AC-AUTH-01). |
| P6-AC-2 | An allowed domain with no roster record cannot activate (AC-AUTH-02). |
| P6-AC-3 | A roster student activates with the correct roll number. The 6th wrong attempt burns the token. Tokens are single-use and expire after 30 minutes. |
| P6-AC-4 | Activation rate limits work: 5 per hour per email, 20 per hour per IP. |
| P6-AC-5 | Session list, revoke and "sign out everywhere" work immediately (AC-AUTH-07). |
| P6-AC-6 | No production domain is hard-coded anywhere (a grep proves it). Dev uses `students.mirai.test`. |
| P6-AC-7 | CHECKS, DB-CHECKS, E2E and AUTHZ pass, with new matrix rows. |

**Owner inputs:** OQ-01 (real domains) and OQ-02 (activation policy) are **not** needed to pass this phase. The defaults are the DB allowlist and roster plus roll number. Production values are required before launch (§14).

#### Prompt 6.1: Kickoff

```text
[Phase 6 · Prompt 6.1 — KICKOFF] Student activation and session management
Follow prompts.md §0. Fresh chat. No code edits in this prompt.
1. Read: prompts.md §0, §3 D-5 and the Phase 6 section; IMPLEMENTATION_STATUS.md; PHASE_HANDOFF.md; plan.md §6.2, §10.1, §4.6, §17.2 (AC-AUTH-01, 02, 06, 07).
2. Run `git status` and compare with the handoff.
3. Verify Phase 5 PASS by re-running DB-CHECKS, CHECKS, E2E and AUTHZ.
4. Confirm the `allowed_email_domain` dev rows exist (`students.mirai.test`). Record that OQ-01 and OQ-02 remain open, and do not invent a production domain.
5. Restate the scope, P6-AC-1…7, out-of-scope items, and the files likely to change.
Completion gate: proceed only if Phase 5 is verified PASS.
```

#### Prompt 6.2: Activation request

```text
[Phase 6 · Prompt 6.2] Activation request (domain allowlist, roster lookup, token email)
Follow prompts.md §0.
Precheck (G1): 6.1 READY.
Read: plan.md §6.2 (sequence diagram and rules), §10.1 item 8.
Implement:
1. `/activate` page (PublicShell, Phase 3 form components) and an `action()`:
   • normalise the email (trim, lowercase);
   • check the domain against active `allowed_email_domain` rows of kind `student` (exact match; wildcard only if a row is stored as `*.domain`);
   • look up the roster: a student with `official_email` = email, status `invited`, `user_id` NULL;
   • **always** return the same generic message ("If you're eligible, we've emailed a link") along the same code path;
   • when eligible, create an `activation_token` (purpose `student_activation`, SHA-256 hash stored, 30 minutes) and send the email through `packages/core/mail`.
2. Rate limits: 5 per hour per email and 20 per hour per IP (the Phase 4 limiter). An audit row `auth.activation_requested` containing the student ID only, never the email in `meta`.
3. Register the action in the matrix (anonymous allowed) and add rows.
Tests: integration tests for the non-allowed domain, the allowed domain without a roster record, an already-activated student, and the eligible case (exactly one email in Mailpit); the rate limits; enumeration safety (identical response bodies).
Run: CHECKS, DB-CHECKS, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 6.3 until all four eligibility cases and the rate-limit tests pass.
```

#### Prompt 6.3: Activation verification and account creation

```text
[Phase 6 · Prompt 6.3] Activation verification (roll-number check, account creation, session)
Follow prompts.md §0.
Precheck (G1): 6.2 deliverables pass.
Read: plan.md §6.2 (verify steps), §10.1 items 1–2.
Implement:
1. `/activate/verify?token=` page: validate the token (exists, unused, unexpired). The form asks for the roll number, a password and a confirmation (minimum 10 characters).
2. On submit, in ONE transaction:
   • a constant-time comparison of the normalised roll number with the roster;
   • on failure, increment `attempts`; at 5 failures, burn the token and show a generic error;
   • on success: create the Better Auth user and credential through its documented server API, set `email_verified`, set `student.user_id`, set `student.status = active` and `activated_at`, mark the token used, and write the audit `auth.activate`.
3. Create a session and redirect to `/app`. (Phase 10 changes the target to `/app/onboarding`; leave a comment that references Phase 10.)
Tests:
• integration: the success path; a wrong roll number five times → burned; an expired token; a reused token; a race (two submissions) → only one user is created;
• E2E: the full activation through Mailpit, using a DEMO student.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 6.4 until the full E2E activation and every failure case pass.
```

#### Prompt 6.4: Session management, settings and member home shell

```text
[Phase 6 · Prompt 6.4] Session management (/app/me/settings) and member home shell
Follow prompts.md §0.
Precheck (G1): 6.3 deliverables pass.
Read: plan.md §5.3 (`/app`, `/app/me/settings` rows), §6.4 (manage sessions), §10.1 item 2.
Implement:
1. `/app/me/settings`, in the MemberShell:
   • a session list (device summary parsed from the user agent, created time, last active, a "this device" marker);
   • revoke a single session;
   • "Sign out everywhere";
   • change password (re-auth required, all other sessions revoked).
   Use `action()` throughout, with audits (`auth.sessions_revoked`).
2. `/app` member home: a greeting, the campus and batch label, and an honest list of available modules (Settings only for now). Navigation entries come from the nav config, with no dead links.
3. Matrix rows for the new actions and routes (self only; another user's session ID → 404).
Tests: E2E revocation takes effect immediately in a second browser context; unit tests for the user-agent parser; tamper tests (revoking another user's session).
Run: CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 6.5 until the revocation E2E and the tamper tests pass.
```

#### Prompt 6.5: Final audit, repair and handoff

```text
[Phase 6 · Prompt 6.5 — FINAL AUDIT, REPAIR & HANDOFF] Student activation and session management
Follow prompts.md §0. This is the mandatory audit: verify and repair.
A1 Re-read Phase 6 (P6-AC-1…7) and plan.md §6.2, §10.1.
A2 Inspect the full diff.
A3 Verify Prompts 6.2–6.4 with evidence.
A4 Run DB-CHECKS, CHECKS, E2E and AUTHZ.
A5 Trace: a DEMO roster student → `/activate` → email → verify → `/app` → settings → sign out everywhere.
A6 Denied: a non-allowed domain; an allowed domain without a roster record; a burned token; a reused token; another user's session ID; anonymous access to `/app/me/settings`.
A7 Scan: `rg -n "msot-hiet|@[a-z0-9-]+\.(org|com|in)" apps packages` must find no hard-coded production domain. No TODOs in the activation code.
A8 Fix and re-run.
A9 Confirm no onboarding, staff-invite or domain-management UI was added.
A10 No secrets or real emails in tests or seeds.
A11 Update IMPLEMENTATION_STATUS.md (Phase 6). List OQ-01 and OQ-02 as required before production.
A12 Update PHASE_HANDOFF.md.
A13 Only intended changes. No commits.
Gate: PASS only if P6-AC-1…7 are all met.
If PASS, end with exactly: "PHASE 6 PASSED — you may start Phase 7 in a new Claude Code chat using its Phase Kickoff prompt."
```

---

### Phase 7: HQ structure and admin management

| | |
|---|---|
| **Purpose** | Super Admin manages campuses, academic structure, campus-admin grants and global settings without code changes. |
| **Prerequisites** | Phase 6 PASS. |
| **Scope** | plan.md §11.1, §11.12 (admin management and global controls: domains, scope toggles, rate limits, MFA policy), §6.6 (add campus, assign President), §4.2; HQ-02, HQ-03, AUTH-06 (staff invites), parts of HQ-05. |
| **Out of scope** | Privacy field editor (Phase 20), audit viewer (Phase 21), scoring settings (Phase 16), landing cards (Phase 19). |
| **Size** | M |

**Acceptance criteria:**

| ID | Criterion |
|---|---|
| P7-AC-1 | HQ can create, edit, deactivate and archive campuses. Archive is blocked while active students or admin grants exist. The slug is immutable once students exist. Sessions: marking one current proposes the next `batch_session_year` rows for confirmation. Batches and sections have full CRUD. Everything is audited, with no code change needed (AC-ROLE-03, structure part). |
| P7-AC-2 | Assign a campus admin: (a) a student of the same campus, with title President or VP, or (b) a staff invite to an allowed **staff** domain, or an audited exception. The staff accept flow covers set password and optional TOTP, per a setting. Re-authentication is required. Audited. |
| P7-AC-3 | One active campus-admin grant per user. A student from another campus is rejected. Revoking keeps the student account (AC-ROLE-04). A staff account is disabled when it holds no grants. Title changes are audited. Nobody can change their own grants (AC-ROLE-08). |
| P7-AC-4 | The settings UI covers allowed student and staff domains (with campus hint), `directory.crossCampus`, `leaderboard.studentScope`, staleness thresholds, rate limits and `security.requireMfaForCampusAdmins`. Everything is Zod-validated, needs re-auth for domain and privacy changes, and is audited. |
| P7-AC-5 | The HqShell campus selector is populated from the DB and only filters data (DS-5). |
| P7-AC-6 | AUTHZ rows exist for every action, and campus admins and students are denied. CHECKS, DB-CHECKS, E2E and AUTHZ pass. |

**Owner inputs:** OQ-02b (official campus names; DEMO labels are fine for dev), OQ-01 (staff domains; dev uses `staff.mirai.test`), OQ-11 (title tiers; default per plan.md §4.5). None of these blocks the phase.

#### Prompt 7.1: Kickoff

```text
[Phase 7 · Prompt 7.1 — KICKOFF] HQ structure and admin management
Follow prompts.md §0. Fresh chat. No code edits in this prompt.
1. Read: prompts.md §0 and the Phase 7 section; IMPLEMENTATION_STATUS.md; PHASE_HANDOFF.md; plan.md §4.2, §4.3 (admin team, campuses, global settings rows), §5.5 (`/hq/campuses`, `/hq/admins`, `/hq/settings`), §6.6, §9.3, §9.4 (role_assignment), §11.1, §11.12, §19.2 (transfer and deactivation edge cases).
2. Run `git status` and compare with the handoff.
3. Verify Phase 6 PASS by re-running DB-CHECKS, CHECKS, E2E and AUTHZ (the activation E2E in particular).
4. Restate the scope, P7-AC-1…6, out-of-scope items, and the files likely to change.
Completion gate: proceed only if Phase 6 is verified PASS.
```

#### Prompt 7.2: Campus, session, batch, section and year-map management

```text
[Phase 7 · Prompt 7.2] Campus structure management (/hq/campuses)
Follow prompts.md §0.
Precheck (G1): 7.1 READY.
Read: plan.md §11.1, §9.3, §6.6 (add campus), §19.2 (campus archived).
Implement (HQ only; `action()` with audit `campus.*`, `session.*`, `batch.*`, `section.*`):
1. `/hq/campuses`: a list (DataTable) with status, student count and active admin count. Create and edit (name, slug, display label, city, state, description, status). Deactivate. Archive, with the precondition checks and bulk-resolution hints.
2. `/hq/campuses/[slug]`: tabs for Sessions, Batches, Sections and Year map. Marking a session current shows the proposed `batch_session_year` increments; HQ confirms before anything is applied. Batch CRUD (start and end year, program, label, status). Section CRUD.
3. The HqShell campus selector (All campuses / a specific campus), stored in the URL or a cookie, used only as a filter (DS-5).
4. Matrix rows: SA allowed; campus admins, students and anonymous denied; a campus admin tampering with another campus's IDs → 404/403.
Tests: integration tests for the archive preconditions and slug immutability; E2E: HQ creates a campus, batch and section, then a student can be added in Phase 8 (assert the structure exists); AUTHZ.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 7.3 until the E2E creation of a new campus structure works without any code change and the AUTHZ rows pass.
```

#### Prompt 7.3: Admin assignment, revocation and staff invitations

```text
[Phase 7 · Prompt 7.3] Campus admin assignment, revocation and staff invites (/hq/admins)
Follow prompts.md §0.
Precheck (G1): 7.2 deliverables pass.
Read: plan.md §4.2, §11.12 (admin management), §10.1 item 5, §6.6 (assign President), §9.4 (role_assignment constraints).
Implement (HQ only; `requireFreshAuth(15)`; audits `role.assign`, `role.revoke`, `role.title_change`):
1. `/hq/admins`: a list of active grants by campus and title, plus history.
2. **Assign** to a campus:
   (a) search that campus's active students → title `president` or `vice_president` (or `other`);
   (b) invite staff → email checked against an allowed **staff** domain, or an explicit audited exception → title `campus_manager`, `faculty_coordinator` or `other`.
   The DB constraints are surfaced as friendly errors: an existing active grant elsewhere means revoke first; a student from another campus is rejected.
3. Staff invite flow: an `activation_token` (purpose `staff_invite`, 7-day expiry, hashed), an email, and `/staff/accept?token=`: set password; TOTP enrolment is required when `security.requireMfaForCampusAdmins` is true. Then the grant becomes active.
4. **Revoke** (reason required): the student account and profile stay. A staff user with no remaining grants is disabled, and their sessions revoked. **Change title.**
5. Self-protection: no user can assign, revoke or retitle themselves. Campus admins have no access to these actions.
Tests:
• integration: every constraint path; revoke keeps the student (AC-ROLE-04); a second active grant is rejected (AC-ROLE-08);
• E2E: assign a President and see their `/admin` access; revoke and see `/admin` denied while `/app` still works; the staff invite accept flow through Mailpit;
• AUTHZ: a campus admin attempting to assign is denied.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 7.4 until AC-ROLE-02 (scope part), AC-ROLE-04 and AC-ROLE-08 are demonstrated by tests.
```

#### Prompt 7.4: Global settings

```text
[Phase 7 · Prompt 7.4] Global settings (/hq/settings: domains, scopes, staleness, rate limits, MFA policy)
Follow prompts.md §0.
Precheck (G1): 7.3 deliverables pass.
Read: plan.md §11.12 (global controls), §20 (configuration values), §4.6 DS-3, §10.1.
Implement (HQ only; audit `settings.update` with before and after):
1. Email domains: student and staff lists (add, deactivate) with an optional campus hint; validation (a bare domain, or `*.domain` only when explicitly entered); `requireFreshAuth`.
2. Access settings: `directory.crossCampus` (default true), `leaderboard.studentScope` (cohort | campus | all; default cohort); `requireFreshAuth`.
3. Operational settings: staleness (`apiHours` 72, `manualDays` 45), activation and login rate limits, `security.requireMfaForCampusAdmins` (default false).
4. Each setting is read through `packages/core/settings` with Zod. The UI shows the defaults and the last editor and time.
Tests: validation errors; audit rows; changing `leaderboard.studentScope` changes what `scopeFor` returns (unit); AUTHZ (SA only).
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 7.5 until the setting changes are audited, validated and reflected in `scopeFor` tests.
```

#### Prompt 7.5: Final audit, repair and handoff

```text
[Phase 7 · Prompt 7.5 — FINAL AUDIT, REPAIR & HANDOFF] HQ structure and admin management
Follow prompts.md §0. This is the mandatory audit: verify and repair.
A1 Re-read Phase 7 (P7-AC-1…6) and plan.md §11.1, §11.12, §4.2.
A2 Inspect the full diff.
A3 Verify Prompts 7.2–7.4 with evidence.
A4 Run DB-CHECKS, CHECKS, E2E and AUTHZ.
A5 Trace: HQ adds campus "DEMO Pune" with a session, batch and section; assigns a staff Campus Manager (invite → accept); assigns a student President; revokes the President; edits the domains.
A6 Denied: a campus admin and a student on every `/hq` action; self-revocation; a cross-campus student as President; an archive with active students.
A7 Scan for TODOs, missing audits on mutations (compare the action registry `audited` flags), and missing loading, empty or error states.
A8 Fix and re-run.
A9 Confirm no privacy field editor, audit viewer or scoring UI was added.
A10 No secrets. Seeds remain DEMO.
A11 Update IMPLEMENTATION_STATUS.md (Phase 7), including the owner inputs OQ-01, OQ-02b, OQ-11.
A12 Update PHASE_HANDOFF.md.
A13 Only intended changes. No commits.
Gate: PASS only if P7-AC-1…6 are all met.
If PASS, end with exactly: "PHASE 7 PASSED — you may start Phase 8 in a new Claude Code chat using its Phase Kickoff prompt."
```

---

### Phase 8: Student records management and CSV export framework

| | |
|---|---|
| **Purpose** | Campus admins and HQ manage student rosters. The reusable export framework is built. |
| **Prerequisites** | Phase 7 PASS. |
| **Scope** | plan.md §11.11 (student management), §14.2 (ListDefinition and CSV), §6.5 (deactivate), §19.2 (transfer); CA-02 (non-import part), EXP-01 and EXP-02 (framework plus CSV), DS-4, PRIV-07 (deactivation). |
| **Out of scope** | CSV import (Phase 9); tabs owned by later phases (Coding, OSS, Work, Readiness, Academics); PDF (Phase 23). |
| **Size** | M |

**Acceptance criteria:**

| ID | Criterion |
|---|---|
| P8-AC-1 | `/admin/students` (own campus) and `/hq/students` (all campuses, with a campus filter) list students. Columns available now: roll number, name, batch, year, section, profile completion % (from fields that exist), activation status. Filters: batch, year, section, track, activation status, profile completion. Server pagination and sorting use `ListQuery`. |
| P8-AC-2 | Add a student (campus fixed for campus admins; chosen by HQ). Edit roster fields. Deactivate and reactivate (reason required). Resend activation. **HQ-only transfer** (ends the enrolment, creates one in the target, prompts revocation of admin grants). Every action is audited and validated: the email must be on an allowed student domain; the roll pattern comes from the campus setting if one is set. |
| P8-AC-3 | The student detail pages (`/admin/students/[id]`, `/hq/students/[id]`) have only the tabs whose data exists: Profile/Roster and Activity. |
| P8-AC-4 | Export framework: the `ListDefinition` registry and `GET /api/v1/exports/[list].csv` share the list's query, Scope and audience-filtered columns. CSV is streamed with a BOM and formula-injection escaping; a filter-context line is optional. Each export writes the audit `export.csv` with its row count. Students are registered. AC-EXP-01 (all filtered rows exported), AC-EXP-02 and AC-EXP-03 pass. |
| P8-AC-5 | Cross-campus tampering is denied for lists, details, mutations and exports. Deactivated students are excluded from default lists (DS-4) and visible through a status filter. |
| P8-AC-6 | CHECKS, DB-CHECKS, E2E and AUTHZ pass. |

#### Prompt 8.1: Kickoff

```text
[Phase 8 · Prompt 8.1 — KICKOFF] Student records management and CSV export framework
Follow prompts.md §0. Fresh chat. No code edits in this prompt.
1. Read: prompts.md §0 and the Phase 8 section; IMPLEMENTATION_STATUS.md; PHASE_HANDOFF.md; plan.md §4.3 (roster rows), §4.5, §5.4, §5.5 (`/hq/students`), §6.5, §11.11 (student management), §14.2, §19.2.
2. Run `git status` and compare with the handoff.
3. Verify Phase 7 PASS by re-running all checks. Confirm that a DEMO campus structure and a campus-admin fixture exist.
4. Restate the scope, P8-AC-1…6, out-of-scope items, and the files likely to change.
Completion gate: proceed only if Phase 7 is verified PASS.
```

#### Prompt 8.2: Student lists

```text
[Phase 8 · Prompt 8.2] Student lists (/admin/students, /hq/students) with filters and server pagination
Follow prompts.md §0.
Precheck (G1): 8.1 READY.
Read: plan.md §11.11 (table columns and filters), §15.2, §4.6 DS-1/DS-4.
Implement:
1. DAL `listStudents(scope, listQuery)`: a scoped SQL query with filters, sorting and keyset or offset pagination (page size ≤ 100), with no fetch-then-filter. `profileCompletion` is computed from the plan.md PROF-01 fields that exist; it grows in Phase 10.
2. `/admin/students` (campus admin, own campus implicit) and `/hq/students` (HQ, with a campus filter from the selector), built on DataTable, FilterBar and FilterDrawer. Projection uses the campus-admin or Super-Admin audience.
3. Matrix rows plus `forbiddenKeys` for each audience; tamper tests for `?campusId=`.
Tests: integration tests for filters, sorting and scope; E2E for both lists at 390 px and desktop; AUTHZ.
Run: CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 8.3 until a campus admin cannot see another campus's students through any parameter (tests).
```

#### Prompt 8.3: Student create, edit, deactivate, transfer and detail page

```text
[Phase 8 · Prompt 8.3] Student CRUD, deactivate/reactivate, resend activation, HQ transfer, detail page
Follow prompts.md §0.
Precheck (G1): 8.2 deliverables pass.
Read: plan.md §11.11, §6.5, §19.2 (transfer, deactivated with grant), §9.4 (enrolment), §14.3 (student.* audits).
Implement (`action()` plus audits):
1. Add a student (roll number, name, email, batch, section, phone?, track?). The campus comes from the grant for campus admins and from a selector for HQ. Validation: the email is on an allowed student domain; roll number normalisation (trim, uppercase); uniqueness errors are shown as friendly messages; the student is created in status `invited` with an active enrolment.
2. Edit roster fields. The campus never changes here.
3. Deactivate and reactivate (reason required). Deactivating a user with an admin grant prompts HQ (campus admins see a warning) and suspends admin access through the existing revocation.
4. Resend activation (rate-limited; reuses Phase 6 token creation).
5. HQ-only transfer: end the current enrolment, create one in the target campus and batch, revoke any old-campus grant (with confirmation), and audit `student.transfer`.
6. Detail pages (`/admin/students/[id]`, `/hq/students/[id]`) with Profile/Roster and Activity tabs. Activity reads that student's audit rows through a scoped DAL. Other tabs are NOT rendered until their phases.
Tests: integration tests for each action, including the transfer invariants (one active enrolment); E2E for add → deactivate → reactivate; AUTHZ rows and tamper tests (a campus admin acting on another campus's student → 404).
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 8.4 until every action is audited and the transfer keeps a single active enrolment.
```

#### Prompt 8.4: Export framework and CSV export of students

```text
[Phase 8 · Prompt 8.4] ListDefinition registry and streaming CSV export (students list first)
Follow prompts.md §0.
Precheck (G1): 8.3 deliverables pass.
Read: plan.md §14.2 (the whole section), §14.3 (export audit), §10.5.
Implement:
1. `packages/core/exports`: `ListDefinition<Row>` (`key`, `filters` schema, `query(scope, filters)`, `columns` with `audience`, `module`), plus a registry.
2. `GET /api/v1/exports/[list].csv?{filters}` through `routeHandler()`. It reuses EXACTLY the list query and Scope with no pagination, filters columns by the requester's audience, and streams with `csv-stringify`. It writes a UTF-8 BOM, ISO-8601 IST timestamps and stable key headers (an optional human header row). **Formula-injection escaping:** values starting with `=`, `+`, `-`, `@`, tab or CR are prefixed with `'`. Line breaks are quoted. Synchronous up to 50,000 rows.
3. Audit `export.csv` with `{list_key, filters, row_count, columns, contains_sensitive}`.
4. Register `students` (campus admin and HQ). Add an Export button in the DataTable's `exportSlot`.
5. Students cannot export lists. That is enforced in the matrix.
Tests:
• AC-EXP-01: seed 237 matching rows with page size 25, and the CSV has 237 data rows;
• AC-EXP-02: a campus-admin export contains only their campus and their columns;
• AC-EXP-03: the escaping cases;
• audit row written;
• AUTHZ: student and anonymous denied.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 8.5 until AC-EXP-01…03 pass.
```

#### Prompt 8.5: Final audit, repair and handoff

```text
[Phase 8 · Prompt 8.5 — FINAL AUDIT, REPAIR & HANDOFF] Student records and CSV export framework
Follow prompts.md §0. This is the mandatory audit: verify and repair.
A1 Re-read Phase 8 (P8-AC-1…6) and plan.md §11.11, §14.2.
A2 Inspect the full diff.
A3 Verify Prompts 8.2–8.4 with evidence.
A4 Run DB-CHECKS, CHECKS, E2E and AUTHZ.
A5 Trace: a campus admin filters, adds, edits, deactivates and exports students; HQ transfers a student between DEMO campuses.
A6 Denied: a cross-campus list, detail, mutation and export by a campus admin; a student export attempt; anonymous access.
A7 Scan for TODOs, placeholder tabs, a missing empty state for zero students, and an unescaped CSV path.
A8 Fix and re-run.
A9 Confirm no import, PDF or later-phase tabs were added.
A10 No secrets. No real student data.
A11 Update IMPLEMENTATION_STATUS.md (Phase 8).
A12 Update PHASE_HANDOFF.md: how to register a ListDefinition and a new detail tab.
A13 Only intended changes. No commits.
Gate: PASS only if P8-AC-1…6 are all met.
If PASS, end with exactly: "PHASE 8 PASSED — you may start Phase 9 in a new Claude Code chat using its Phase Kickoff prompt."
```

---

### Phase 9: Student CSV import

| | |
|---|---|
| **Purpose** | A safe bulk roster import with a dry run, an all-or-nothing apply and a report. |
| **Prerequisites** | Phase 8 PASS. |
| **Scope** | plan.md §14.1.1, §14.1.2 (roster columns; **handle columns are added in Phase 10**; academic columns are rejected until Phase 15); IMP-01; `import_job` and `import_job_row` tables (plan.md §9.11). |
| **Out of scope** | The academic import (Phase 15) and handle columns (Phase 10). |
| **Size** | M |

**Acceptance criteria:**

| ID | Criterion |
|---|---|
| P9-AC-1 | Upload limits: UTF-8 (BOM accepted), ≤ 2 MB, ≤ 5,000 rows. The file is parsed in memory. Only the SHA-256 hash and parsed rows are stored. Header validation reports missing and unknown columns. Academic columns cause a whole-file rejection with a clear message. |
| P9-AC-2 | Row rules follow plan.md §14.1.2: a roll number from another campus is rejected; an empty cell means no change; `__CLEAR__` clears; year maps to a batch through `batch_session_year`; the section must exist in the batch; the email must be on an allowed domain. |
| P9-AC-3 | The dry run writes nothing (AC-IMP-01). The preview shows creates, updates (with a diff), unchanged rows, and rejected rows with row-level reasons. Confirm (within 24 h) re-validates and applies in one transaction, all or nothing. The report CSV can be downloaded. The import is audited (AC-IMP-02). |
| P9-AC-4 | Optional bulk activation emails after apply (checkbox, off by default; capped and rate-limited), with per-email outcomes in the report. |
| P9-AC-5 | Scope: campus admins import only into their own campus (from the grant); HQ chooses the campus. Import jobs are visible only within scope. Tampering is denied. |
| P9-AC-6 | CHECKS, DB-CHECKS, E2E and AUTHZ pass. |

#### Prompt 9.1: Kickoff

```text
[Phase 9 · Prompt 9.1 — KICKOFF] Student CSV import
Follow prompts.md §0. Fresh chat. No code edits in this prompt.
1. Read: prompts.md §0 and the Phase 9 section; IMPLEMENTATION_STATUS.md; PHASE_HANDOFF.md; plan.md §6.5 (onboard a batch), §9.11 (import_job tables), §14.1.1, §14.1.2, §17.2 (AC-IMP-01, 02).
2. Run `git status` and compare with the handoff.
3. Verify Phase 8 PASS by re-running all checks, including AC-EXP-01…03.
4. Restate the scope, P9-AC-1…6, out-of-scope items (handle and academic columns), and the files likely to change.
Completion gate: proceed only if Phase 8 is verified PASS.
```

#### Prompt 9.2: Import pipeline core

```text
[Phase 9 · Prompt 9.2] Import pipeline core (parse, validate, dry run, job storage)
Follow prompts.md §0.
Precheck (G1): 9.1 READY.
Read: plan.md §14.1.1, §14.1.2, §9.11.
Implement:
1. A migration for `import_job` and `import_job_row` exactly as plan.md §9.11 specifies, with a 30-day retention timestamp. The raw file is never stored.
2. `packages/core/imports`: a generic pipeline `{ contract (Zod header plus row schema), resolveRefs, matchExisting, diff }` that is reusable by Phase 15. Strict parsing with `csv-parse`; BOM and line-ending normalisation; non-UTF-8 rejected with guidance.
3. The student contract (roster columns only): `roll_no` (required, normalised), `name`, `email` (required for new students; allowed domain), `year` (required for new; mapped through `batch_session_year` of the importing campus and the current session), `section` (must exist in the resolved batch), `phone` (E.164 or a 10-digit Indian mobile number), `track`. Academic columns → whole-file rejection with the message "Academic columns are Super-Admin-only and become available in Phase 15". Handle columns → rejected with "available after Phase 10".
4. Rules: match by roll number within the campus; a roll number that exists on another campus → row rejected; an empty cell → no change; `__CLEAR__` → clear (shown in the diff); duplicates within the file → rejected.
5. The dry run produces `import_job_row` rows (create, update, unchanged, reject, with errors) and writes NOTHING to `student` or `enrolment`.
Tests: a fixture CSV covering every rule; an assertion that the dry run leaves student rows unchanged (AC-IMP-01); the cross-campus roll rejection and the empty-versus-`__CLEAR__` cases (AC-IMP-02).
Run: CHECKS, DB-CHECKS.
Report in §0.4 format.
Completion gate: do not continue to 9.3 until AC-IMP-01 and AC-IMP-02 pass at pipeline level.
```

#### Prompt 9.3: Preview UI, confirm and apply, report, bulk activation

```text
[Phase 9 · Prompt 9.3] Import preview UI, transactional apply, report download, bulk activation emails
Follow prompts.md §0.
Precheck (G1): 9.2 deliverables pass.
Read: plan.md §6.5, §14.1.1 steps 4–6, §5.4 (`/admin/students/import`, `/admin/imports/[jobId]`).
Implement:
1. `/admin/students/import` (own campus) and `/hq/students/import` (campus selector): an upload form (size and type checks on client and server), then a redirect to `/admin/imports/[jobId]` (or the HQ equivalent) showing summary counts, a filterable preview table (diffs; rejection reasons per row) and a **Confirm** button.
2. Confirm (within 24 h; expired → status `expired`): re-validate against current DB state, then apply in ONE transaction (all or nothing), then audit `import.apply` with summary counts, then set the job status to `applied`. On any error, roll back and mark the job `failed`, with the reason.
3. A downloadable report CSV of row outcomes, using the Phase 8 CSV utilities and escaping.
4. Optional checkbox "Send activation emails to new students" (default off): send in capped batches (≤ 500 per run) through the Phase 6 token flow, record per-email outcomes, rate-limited. (Phase 11 moves this onto the worker queue.)
5. Matrix rows: a campus admin can see and apply only their own campus's jobs; tampering with a jobId → 404.
Tests: E2E upload → preview → confirm → students exist; a forced mid-apply failure rolls back everything; an expired job cannot be confirmed; AUTHZ.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 9.4 until all-or-nothing behaviour and expiry are proven by tests.
```

#### Prompt 9.4: Final audit, repair and handoff

```text
[Phase 9 · Prompt 9.4 — FINAL AUDIT, REPAIR & HANDOFF] Student CSV import
Follow prompts.md §0. This is the mandatory audit: verify and repair.
A1 Re-read Phase 9 (P9-AC-1…6) and plan.md §14.1.
A2 Inspect the full diff.
A3 Verify Prompts 9.2–9.3 with evidence.
A4 Run DB-CHECKS, CHECKS, E2E and AUTHZ.
A5 Trace: a campus admin imports a 60-row DEMO batch with 3 bad rows → reviews the preview → confirms → sends activation emails → a DEMO student activates.
A6 Denied: a campus admin importing into or viewing another campus's job; a student or anonymous user calling the import endpoints; academic columns from a campus admin.
A7 Scan: no raw file persisted (search the storage paths), no TODOs, every error message actionable.
A8 Fix and re-run.
A9 Confirm academic and handle columns are still rejected, with the planned messages.
A10 No real roster data in fixtures.
A11 Update IMPLEMENTATION_STATUS.md (Phase 9). Owner input OQ-03 (roll formats and roster files) is required before production.
A12 Update PHASE_HANDOFF.md: how to define a new import contract (used in Phase 15).
A13 Only intended changes. No commits.
Gate: PASS only if P9-AC-1…6 are all met.
If PASS, end with exactly: "PHASE 9 PASSED — you may start Phase 10 in a new Claude Code chat using its Phase Kickoff prompt."
```

---

### Phase 10: Onboarding gate and profile editing

| | |
|---|---|
| **Purpose** | Students complete the required profile. Profile data is normalised. Member modules unlock only after completion. |
| **Prerequisites** | Phase 9 PASS. |
| **Scope** | plan.md §6.3, §11.2, §4.5 (sharing opt-ins), §9.4 (`student_profile`, `field_visibility_override`), §9.5 (`external_account`); PROF-01…05, IMP-01 (handle columns), AC-AUTH-03 (completion), 04, 05, AC-PROF-01, 06. |
| **Out of scope** | GitHub OAuth ownership (Phase 12), live handle validation (Phase 11 adds Codeforces `user.info`), directory and profile view (Phase 20). |
| **Size** | M |

**Acceptance criteria:**

| ID | Criterion |
|---|---|
| P10-AC-1 | Normalisers for GitHub, LinkedIn, Resume, LeetCode, Codeforces (pattern only), CodeChef, GFG, HackerRank and portfolio follow plan.md §11.2. Valid variants are accepted and wrong-platform URLs rejected (AC-PROF-06). |
| P10-AC-2 | `external_account`: one active handle per platform per student, unique across students (a conflict gives a friendly message and an admin flag). Changing a handle deactivates the old row. GitHub stays `unverified` until Phase 12. |
| P10-AC-3 | The onboarding wizard (plan.md §6.3, three steps) sets `profile_completed_at`. The gate is enforced on the server (`ProfileIncomplete`) for member modules except onboarding and settings. `/practice` is unaffected (AC-AUTH-05). Activation now redirects to `/app/onboarding`. |
| P10-AC-4 | Edit Profile: only student-controlled fields are editable. Locked fields are shown read-only and rejected on the server (AC-PROF-01). Optional platforms can be added later (AC-AUTH-04). Resume sharing is an opt-in. "Preview as members" uses the members projector. Limits from plan.md §11.2 apply, plus 30 saves per hour. |
| P10-AC-5 | The import contract accepts the handle columns through the same normalisers (IMP-01 complete). Campus admins can correct handles for their own campus (audited). |
| P10-AC-6 | CHECKS, DB-CHECKS, E2E and AUTHZ pass. |

#### Prompt 10.1: Kickoff

```text
[Phase 10 · Prompt 10.1 — KICKOFF] Onboarding gate and profile editing
Follow prompts.md §0. Fresh chat. No code edits in this prompt.
1. Read: prompts.md §0 and the Phase 10 section; IMPLEMENTATION_STATUS.md; PHASE_HANDOFF.md; plan.md §4.5, §6.3, §11.2, §9.4, §9.5, §17.2 (AC-AUTH-03…05, AC-PROF-01, 06).
2. Run `git status` and compare with the handoff.
3. Verify Phase 9 PASS by re-running all checks.
4. Restate the scope, P10-AC-1…6, out-of-scope items (GitHub OAuth, directory), and the files likely to change.
Completion gate: proceed only if Phase 9 is verified PASS.
```

#### Prompt 10.2: Normalisers, external accounts, import handle columns, admin correction

```text
[Phase 10 · Prompt 10.2] URL/handle normalisers, external_account service, import handle columns, admin handle correction
Follow prompts.md §0.
Precheck (G1): 10.1 READY.
Read: plan.md §11.2 (the normalisation table), §9.5 (external_account), §14.1.2 (handle columns), §4.3 (platform handles row).
Implement:
1. `packages/core/profiles/normalize.ts`: one normaliser per platform returning `{handle, handleNormalized, url}` or a typed error, exactly per plan.md §11.2. Resume accepts any `https` URL (tracking stripped) with a warning for hosts outside the suggested list. The server never fetches these URLs.
2. External account service (DAL plus `action()`): link or change (old row → `active=false`, history kept), unlink; uniqueness conflicts surface as "This handle is already linked. Contact your campus admin" plus an admin-visible conflict flag; GitHub rows have `ownership_verified_at = NULL`.
3. Extend the Phase 9 student import contract with the handle columns `github, linkedin, leetcode, codeforces, codechef, gfg, hackerrank`, using the same normalisers. Conflicts → row rejected.
4. Campus-admin and HQ handle correction on the student detail Profile tab (own campus only), audited as `student.update`.
Tests: a table-driven unit test per platform (valid and invalid variants, wrong platform); integration tests for uniqueness and handle change; import rows with handles; AUTHZ for correction (a campus admin on another campus → 404).
Run: CHECKS, DB-CHECKS, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 10.3 until every normaliser case passes and the import handles columns correctly.
```

#### Prompt 10.3: Onboarding wizard and profile gate

```text
[Phase 10 · Prompt 10.3] Onboarding wizard and server-side profile gate
Follow prompts.md §0.
Precheck (G1): 10.2 deliverables pass.
Read: plan.md §6.3, §4.4 (layer 2), §5.3 (`/app/onboarding`).
Implement:
1. `/app/onboarding` (MemberShell, allowed while the profile is incomplete): roster fields read-only.
   • Step 1, required: GitHub, LinkedIn, Resume URL, LeetCode, with live normalisation feedback.
   • Step 2, optional and skippable: Codeforces, CodeChef, GFG, HackerRank, portfolio, bio, skills, track, phone.
   • Step 3: "How others see you" preview (members projector) and sharing opt-ins.
   Saving sets `profile_completed_at`. (The first-sync enqueue arrives in Phase 11; leave a typed hook with no fake behaviour.)
2. Profile gate: `getViewer().student.profileComplete` uses the real required fields. Member DAL calls throw `ProfileIncomplete`. `/app/*` (except onboarding and settings) redirects to `/app/onboarding`. `/practice` and public routes are unaffected.
3. Change the activation success redirect to `/app/onboarding` (remove the Phase 6 note).
Tests: E2E for an activated DEMO student: blocked from `/app` → completes onboarding → `/app` accessible; an incomplete student can still open `/practice` (AC-AUTH-05); a server-side gate test calling a member DAL function; AUTHZ rows for incomplete-student fixtures.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 10.4 until AC-AUTH-03 (completion part) and AC-AUTH-05 pass in E2E.
```

#### Prompt 10.4: Edit Profile, preview and sharing opt-ins

```text
[Phase 10 · Prompt 10.4] Edit Profile (/app/me/profile), member preview, sharing opt-ins, limits
Follow prompts.md §0.
Precheck (G1): 10.3 deliverables pass.
Read: plan.md §11.2 (locked fields, limits), §4.5 (resume opt-in), §5.3 (`/app/me/profile`).
Implement:
1. `/app/me/profile`, with sections About (bio ≤ 600, skills ≤ 30, interests, track), Links (required plus optional platforms, portfolio, ≤ 5 other links) and Sharing (resume → members opt-in, via `field_visibility_override`, which can only narrow or use the opt-ins the registry allows).
2. Locked fields (name, roll number, email, campus, batch, section, plus academics, admin role, review state and mentor rating, which arrive later) are shown read-only with "Contact your campus admin". The server schemas reject any attempt to set them (`strict`).
3. "Preview as other students see you" renders through the `members` projector.
4. A rate limit of 30 profile saves per hour per student.
Tests: AC-PROF-01 (a tampered request trying to change `roll_no` or `campus_id` is rejected or ignored, and no DB change happens); AC-AUTH-04 (add Codeforces later); a preview contains no email, phone or roll number; the rate limit; E2E edit flow at 390 px.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 10.5 until AC-PROF-01 and AC-AUTH-04 pass.
```

#### Prompt 10.5: Final audit, repair and handoff

```text
[Phase 10 · Prompt 10.5 — FINAL AUDIT, REPAIR & HANDOFF] Onboarding gate and profile editing
Follow prompts.md §0. This is the mandatory audit: verify and repair.
A1 Re-read Phase 10 (P10-AC-1…6) and plan.md §6.3, §11.2, §4.5.
A2 Inspect the full diff.
A3 Verify Prompts 10.2–10.4 with evidence.
A4 Run DB-CHECKS, CHECKS, E2E and AUTHZ.
A5 Trace: activate → onboarding → required links → optional skipped → `/app` → edit profile → add Codeforces → preview.
A6 Denied: an incomplete student reaching member modules; locked-field tampering; a duplicate handle across students; a campus admin correcting another campus's handle.
A7 Scan: no upload controls or endpoints (PRIV-06); no TODOs; empty and error states on every form.
A8 Fix and re-run.
A9 Confirm no GitHub OAuth, live platform fetching or directory was added.
A10 No secrets. DEMO data only.
A11 Update IMPLEMENTATION_STATUS.md (Phase 10).
A12 Update PHASE_HANDOFF.md, including the first-sync hook location for Phase 11.
A13 Only intended changes. No commits.
Gate: PASS only if P10-AC-1…6 are all met.
If PASS, end with exactly: "PHASE 10 PASSED — you may start Phase 11 in a new Claude Code chat using its Phase Kickoff prompt."
```

---

### Phase 11: Integration framework, worker and Codeforces

| | |
|---|---|
| **Purpose** | Background jobs, an honest sync-state model, and the first official integration. |
| **Prerequisites** | Phase 10 PASS. |
| **Scope** | plan.md §8.3 (jobs), §12.1 (Codeforces row), §12.3, §12.6, §12.7, §12.8, §9.5 (`platform_sync_state`, `coding_metrics_current`, `coding_metrics_history`); CP-03, CP-08, INT-01, REL-01 (jobs). |
| **Out of scope** | GitHub (Phase 12), manual LeetCode, CodeChef and GFG (Phase 14), leaderboards (Phase 14), automated LeetCode and CodeChef (conditional). |
| **Size** | M |

**Acceptance criteria:**

| ID | Criterion |
|---|---|
| P11-AC-1 | The pg-boss worker runs: queues are created per the installed version's API; singleton keys; retries with backoff (30 s → 30 min, at most 5); the final failure is recorded in the sync state; schedules use Asia/Kolkata; a heartbeat. The Phase 9 bulk activation emails run on the queue. `/hq/jobs` shows queues, recent runs and failures, with a manual re-run (Super Admin only). |
| P11-AC-2 | The adapter interface (plan.md §12.8) and the shared HTTP client: per-host token bucket, 10 s timeout, 3 retries with jitter, generic User-Agent, response size cap, no tokens in logs. The sync-state and metrics tables exist, with NULL meaning "not available". States are mapped per plan.md §12.6, with staleness taken from settings. |
| P11-AC-3 | The Codeforces adapter: batch `user.info` (chunked), `user.rating`, `user.status` with an incremental solved count, a global limit of one request per 2 s, and Cloudflare or 503 handling (→ `fetch_failed`, keeping the last good data). Contract tests run on fixtures recorded from **real** API responses. One documented live run with its actual output. Handle validation when linking (3 s timeout, soft failure). |
| P11-AC-4 | A daily canary job with a known public handle. An adapter `degraded` flag, shown in `/hq/jobs`. |
| P11-AC-5 | A student sees their Codeforces stats with a DataStateBadge (a minimal own-stats card on `/app/me/profile`). Resync: own, rate-limited; campus admin for a student of their own campus, rate-limited. The onboarding first-sync hook enqueues a real job. |
| P11-AC-6 | CHECKS, DB-CHECKS, E2E and AUTHZ pass. |

#### Prompt 11.1: Kickoff

```text
[Phase 11 · Prompt 11.1 — KICKOFF] Integration framework, worker and Codeforces
Follow prompts.md §0. Fresh chat. No code edits in this prompt.
1. Read: prompts.md §0 (G4!) and the Phase 11 section; IMPLEMENTATION_STATUS.md; PHASE_HANDOFF.md; plan.md §8.3, §9.5, §12.1, §12.3, §12.6–§12.8, §18.2; ADR-0004, ADR-0005; the official Codeforces API help page (https://codeforces.com/apiHelp), read through your tools.
2. Run `git status` and compare with the handoff.
3. Verify Phase 10 PASS by re-running all checks.
4. Check the pg-boss version (`pnpm view pg-boss version`) and plan to follow THAT version's docs (queue creation, schedules, singleton keys, retries).
5. Restate the scope, P11-AC-1…6, out-of-scope items, and the files likely to change (`apps/worker/**`, `packages/integrations/**`, `packages/db` migrations, `/hq/jobs`).
Completion gate: proceed only if Phase 10 is verified PASS.
```

#### Prompt 11.2: pg-boss worker, job conventions and /hq/jobs

```text
[Phase 11 · Prompt 11.2] pg-boss worker, job conventions, /hq/jobs dashboard
Follow prompts.md §0.
Precheck (G1): 11.1 READY.
Read: plan.md §8.3 (jobs table, retry rules), §18.2, §18.4 (`/hq/jobs`).
Implement:
1. `apps/worker`: a pg-boss bootstrap using the installed version's API (schema, queue creation, graceful stop); a job-registration convention (name, handler, singleton key builder, retry and backoff policy: 30 s → 30 min, at most 5; schedule cron with Asia/Kolkata); structured logs; a health heartbeat row or port.
2. A web-side `enqueue()` helper in `packages/core/jobs`, used by actions.
3. Move the Phase 9 bulk activation emails onto a queue (`email.send`). The import report still records per-email outcomes.
4. `/hq/jobs` (Super Admin): queues, counts by state, recent failures with reasons, manual re-run (audited), adapter health placeholder rows that are filled in by 11.3 (no fake data; show "no adapters registered" until then).
Tests: integration tests (worker against the test DB): a job runs; retry and backoff are applied; a singleton prevents duplicates; the email job sends through Mailpit; AUTHZ for `/hq/jobs`.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 11.3 until the singleton, retry and email-queue tests pass.
```

#### Prompt 11.3: Adapter framework, sync state, metrics tables, canary

```text
[Phase 11 · Prompt 11.3] Adapter framework, shared HTTP client, sync state, metrics tables, canary
Follow prompts.md §0.
Precheck (G1): 11.2 deliverables pass.
Read: plan.md §12.6 (data states), §12.7, §12.8 (interfaces), §9.5 (sync state and metrics tables).
Implement:
1. Migrations: `platform_sync_state`, `coding_metrics_current` (NULL = not available; `field_availability jsonb`; source api or manual; `verified_by`; `as_of`), and `coding_metrics_history`, with the indexes from plan.md §9.5.
2. `packages/integrations/http`: per-host token bucket, 10 s timeout, 3 retries with jitter honouring `retry-after`, the generic User-Agent `CampusMSOT-Sync/1.0`, a 1 MB response cap, logging with no tokens.
3. The `PlatformAdapter` and `AdapterResult` types (plan.md §12.8), and a persistence service in the worker that maps results to the sync-state transitions in plan.md §12.6. Staleness thresholds come from settings. The last good data is never overwritten by a failure.
4. A shared `DataState` → UI mapping for DataStateBadge.
5. A canary job convention (one per adapter, daily) that sets an adapter `degraded` flag on failure. Surface it in `/hq/jobs`.
Tests: unit tests for the state machine (every transition, including stale and fetch-failed keeping the old values), HTTP client retries and caps, and NULL-versus-0 handling.
Run: CHECKS, DB-CHECKS.
Report in §0.4 format.
Completion gate: do not continue to 11.4 until every state-transition test passes and no code path writes 0 for missing data.
```

#### Prompt 11.4: Codeforces adapter

```text
[Phase 11 · Prompt 11.4] Codeforces adapter (official API), jobs, link-time validation, student/admin views
Follow prompts.md §0.
Precheck (G1): 11.3 deliverables pass.
Read: plan.md §12.3, §12.1 (Codeforces row), §11.4 (Codeforces columns), §19.2; https://codeforces.com/apiHelp (method pages for `user.info`, `user.rating`, `user.status`).
Implement:
1. `packages/integrations/codeforces`: a global limiter of ≤ 1 request per 2 s; `user.info` batched with `;`-separated handles (chunked by URL length) → rating, maxRating, rank, maxRank, with invalid handles → `not_found`; `user.rating` → contests count and last change; `user.status` paged newest-first until the last seen submission ID → solved = unique `(contestId, index)` with verdict `OK`; Cloudflare challenge or 503 → `blocked` or `upstream_error`.
2. Jobs: `sync.codeforces.batch` every 12 h (singleton), a per-handle detail job, and the canary (a well-known public handle). Wire the onboarding first-sync hook and handle changes to enqueue syncs.
3. Link-time validation: `user.info` with a 3 s timeout. On timeout, accept as `pending_first_sync` (soft failure) instead of blocking the student.
4. Views: an own Codeforces card on `/app/me/profile` (stats plus DataStateBadge); "Resync now" for the student (own, 3 per hour) and the campus admin (own campus, 10 per hour), both audited.
5. **Record real fixtures:** run the adapter once against the live API for 2–3 well-known public handles. Save sanitised responses as contract-test fixtures, and paste the actual run output into the report (G4, G12).
Tests: contract tests on the recorded fixtures; limiter timing; error mapping; AUTHZ for the resync actions (a campus admin on another campus → 404).
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format, with the live run evidence.
Completion gate: do not continue to 11.5 until a real live run has succeeded (or, if the Codeforces API is unreachable, report BLOCKED with the evidence; do not fake it) and the contract tests pass.
```

#### Prompt 11.5: Final audit, repair and handoff

```text
[Phase 11 · Prompt 11.5 — FINAL AUDIT, REPAIR & HANDOFF] Integration framework, worker and Codeforces
Follow prompts.md §0. This is the mandatory audit: verify and repair.
A1 Re-read Phase 11 (P11-AC-1…6) and plan.md §8.3, §12.3, §12.6–§12.8.
A2 Inspect the full diff.
A3 Verify Prompts 11.2–11.4 with evidence (including the live run output).
A4 Run DB-CHECKS, CHECKS, E2E and AUTHZ. Start the worker and confirm the scheduled jobs register.
A5 Trace: a student links Codeforces → validated → synced → card shows the stats and "Updated …"; a simulated failure → "Couldn't refresh" with the old values kept; the canary runs.
A6 Denied: a student resyncing another student; a campus admin resyncing another campus; a non-Super Admin opening `/hq/jobs`.
A7 Scan: no fabricated numbers; NULL is not rendered as 0; no tokens in logs; no TODOs.
A8 Fix and re-run.
A9 Confirm no GitHub, leaderboard or automated LeetCode/CodeChef code was added.
A10 No secrets. Fixtures contain public data only.
A11 Update IMPLEMENTATION_STATUS.md (Phase 11).
A12 Update PHASE_HANDOFF.md: how to add an adapter, the job names, the state semantics.
A13 Only intended changes. No commits.
Gate: PASS only if P11-AC-1…6 are all met.
If PASS, end with exactly: "PHASE 11 PASSED — you may start Phase 12 in a new Claude Code chat using its Phase Kickoff prompt."
```

---

### Phase 12: GitHub integration and Open Source Tracker

| | |
|---|---|
| **Purpose** | Verified GitHub ownership, real PR and contribution data, and the Open Source Tracker. |
| **Prerequisites** | Phase 11 PASS. **Owner inputs:** a GitHub OAuth App per environment (`GITHUB_OAUTH_CLIENT_ID` and `GITHUB_OAUTH_CLIENT_SECRET`, callback set to the local URL), and either a GitHub App (`GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_INSTALLATION_ID`) or a fine-grained token `GITHUB_SYNC_TOKEN` with public read access only. |
| **Scope** | plan.md §11.5, §12.2, §9.5 (gh_*, oss_*, github_activity_current); OSS-01…06; AC-OSS-01…03; OQ-05 (default merged); OQ-25 (verified ownership required for readiness). |
| **Out of scope** | Readiness math (Phase 16), directory profile sections (Phase 20). |
| **Size** | L (follow G14 if context gets tight) |

**Acceptance criteria:**

| ID | Criterion |
|---|---|
| P12-AC-1 | OAuth "Verify with GitHub" (no scopes) stores the numeric `platform_user_id`, the login and `ownership_verified_at`. A login mismatch updates the handle to the verified login. Unlinking works. |
| P12-AC-2 | PR sync uses GraphQL search as the primary path and REST search as the fallback. It paginates; splits date windows when results exceed 1,000; syncs incrementally with `updated:>=`; follows the search-rate token bucket; uses advanced-search-compatible syntax. Tables: `gh_owner`, `gh_repository`, `gh_pull_request` (dedup on `github_id`), `github_activity_current` (365-day contributions plus the restricted count). |
| P12-AC-3 | Classification follows OSS policy v1 (plan.md §11.5): self-owned, denylist, bot, spam/invalid labels, enrolment-window toggle, with a recorded `disqualify_reason`. The policy is versioned and editable by HQ, and a change triggers reclassification. AC-OSS-03 passes. |
| P12-AC-4 | The OSS UI: an own summary (four counts kept separate, repos, orgs, last PR, last synced, a limitations note); a leaderboard (metric selector defaulting to merged; filters; cohort scope; own row pinned); a detail page (PR table, grouped counts, 12-month chart); admin and HQ views; PR disqualification (reason; audited; shown to the student); the student detail OSS tab; the ListDefinitions `oss.leaderboard` and `oss.prs`. AC-OSS-01 and AC-OSS-02 pass. |
| P12-AC-5 | Live verification: a real sync for at least 2 GitHub accounts the owner provides or approves, with the actual counts recorded in the report. Contract fixtures are recorded from real responses. |
| P12-AC-6 | CHECKS, DB-CHECKS, E2E and AUTHZ pass. |

#### Prompt 12.1: Kickoff and credential check

```text
[Phase 12 · Prompt 12.1 — KICKOFF] GitHub integration and Open Source Tracker
Follow prompts.md §0 (G4, G6, G15). Fresh chat. No code edits in this prompt.
1. Read: prompts.md §0 and the Phase 12 section; IMPLEMENTATION_STATUS.md; PHASE_HANDOFF.md; plan.md §11.5, §12.1 (GitHub row), §12.2, §9.5, §13.3 (Open Source and Projects & GitHub inputs, for context), §17.2 AC-OSS-*; the official GitHub docs (GraphQL search and rate limits; REST search; OAuth Apps; GitHub Apps or fine-grained tokens; `contributionsCollection`), read through your tools.
2. Run `git status` and compare with the handoff.
3. Verify Phase 11 PASS by re-running all checks and checking the live-run evidence in the status file.
4. Check the owner inputs by VARIABLE NAME only (never print values): `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`, and either (`GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_INSTALLATION_ID`) or `GITHUB_SYNC_TOKEN`. Ask the owner for 2+ GitHub accounts approved for the live test. If anything is missing, report BLOCKED, with step-by-step instructions for creating a GitHub OAuth App (callback URL) and a GitHub App or fine-grained public-read token, and ask the owner to put the values in the local `.env`.
5. Restate the scope, P12-AC-1…6 and the files likely to change.
Completion gate: proceed only if Phase 11 is verified PASS AND the credentials are present. Otherwise status BLOCKED.
```

#### Prompt 12.2: GitHub OAuth ownership linking

```text
[Phase 12 · Prompt 12.2] GitHub ownership verification via OAuth (no scopes)
Follow prompts.md §0.
Precheck (G1): 12.1 READY, with the credentials present.
Read: plan.md §11.2 (ownership), §12.2 step 1, §10.5 (third-party tokens row); the GitHub OAuth App docs.
Implement:
1. A "Verify with GitHub" flow, in onboarding step 1 and in Edit Profile: an OAuth authorization request with **no scopes** and a state parameter (CSRF); a callback that exchanges the code server-side, reads the authenticated user (numeric ID and login), stores `platform_user_id`, `ownership_verified_at` and the login on `external_account`, and discards the access token immediately (it is never persisted). Use Better Auth's account linking only if it fits these constraints; otherwise use a minimal custom flow. Justify the choice.
2. Mismatch: if the verified login differs from the entered handle, update the handle to the verified login and inform the student. If the GitHub user ID is already linked to another student → conflict flag.
3. Unlink: the verification is removed. Readiness counting stops later (Phase 16).
4. Audit `external_account.verify` and `external_account.unlink`.
Tests: unit and integration tests with a mocked OAuth server for code exchange, state validation and mismatch handling; a live manual verification by the owner (record the outcome in the report: the GitHub account login and that it verified; no tokens); AUTHZ.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 12.3 until one real account has been verified end to end and no access token is stored (check the DB).
```

#### Prompt 12.3: PR and contribution sync engine

```text
[Phase 12 · Prompt 12.3] GitHub PR and contribution sync (tables, GraphQL search, pagination, incremental)
Follow prompts.md §0.
Precheck (G1): 12.2 deliverables pass.
Read: plan.md §12.2 steps 2–6, §9.5 (gh_owner, gh_repository, gh_pull_request, github_activity_current), §8.3 (`sync.github.student`).
Implement:
1. Migrations for `gh_owner`, `gh_repository`, `gh_pull_request` (UNIQUE `github_id`; indexes per plan.md) and `github_activity_current`.
2. `packages/integrations/github`: a server auth client (GitHub App installation token or `GITHUB_SYNC_TOKEN`); GraphQL search `is:pr author:<login>` returning the PullRequest fields listed in plan.md §12.2 step 2 (verify every field name against the current schema docs); 100 per page; date-window splitting when `issueCount > 1000`; incremental `updated:>=<last_success − 1 day>`; a search token bucket of 1 request per 2.2 s; REST search fallback; error mapping (404 → `not_found`, 403/secondary limit → honour `retry-after`, 5xx → retry).
3. Contributions: `contributionsCollection(from, to)` with `contributionCalendar.totalContributions` and `restrictedContributionsCount` for the rolling 365 days.
4. The `sync.github.student` job (singleton per student, staggered every 24 h; triggered on verify, handle change and manual resync) plus the canary. Upsert PRs, owners and repos; record the sync state.
5. **Live run:** sync the approved accounts. Record the actual PR counts and contribution totals in the report, and save sanitised fixtures for the contract tests.
Tests: contract tests on the fixtures; window splitting (simulated `issueCount` 2,500); dedup across two syncs (the same PR stored once); error mapping.
Run: CHECKS, DB-CHECKS.
Report in §0.4 format, with the live-run evidence.
Completion gate: do not continue to 12.4 until the live sync succeeded for the approved accounts and the dedup tests pass.
```

#### Prompt 12.4: Classification, OSS policy and metrics

```text
[Phase 12 · Prompt 12.4] Qualifying-PR classification, versioned OSS policy, oss_metrics_current
Follow prompts.md §0.
Precheck (G1): 12.3 deliverables pass.
Read: plan.md §11.5 (the qualifying-PR policy, rules 1–9), §9.5 (`oss_policy_version`, `oss_metrics_current`), §3.2 CR-07.
Implement:
1. Migrations for `oss_policy_version` (one active) and `oss_metrics_current`.
2. The policy v1 defaults exactly as plan.md §11.5. A classifier sets `qualifying` and `disqualify_reason` (self_owned, bot, excluded_owner, spam_label, before_window, admin_disqualified). "External" means rules 3 and 4 pass. `merged_external_verified` counts only PRs from verified accounts (OQ-25) that are not admin-disqualified.
3. Metrics: total qualifying, open, merged, closed-unmerged (state closed AND merged_at NULL), repos_count, orgs_count (owner type Organization), last_pr_at, as_of.
4. HQ policy page (`/hq/settings/oss`): edit as a new version (denylist; exclude-other-MSOT-students toggle, default off; enrolment-window toggle, default off). Activation enqueues a reclassification job. Audited.
Tests: a classifier unit test per rule; AC-OSS-03 (self-owned excluded, bot excluded, duplicate counted once); a reclassification after a policy change; metric counts on a fixture set.
Run: CHECKS, DB-CHECKS, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 12.5 until every classifier rule and AC-OSS-03 pass.
```

#### Prompt 12.5: Open Source Tracker UI, admin views, disqualification, exports

```text
[Phase 12 · Prompt 12.5] Open Source Tracker UI (/app/open-source), detail, admin/HQ views, PR disqualification, exports
Follow prompts.md §0.
Precheck (G1): 12.4 deliverables pass.
Read: plan.md §11.5 (UI bullets), §5.3–§5.5 (open-source routes), §4.3 (OSS row), §4.6 DS-3, §14.2.
Implement:
1. `/app/open-source`:
   • the own summary card (Total, Open, Merged, Closed-not-merged, kept separate; repos; orgs; last PR; last synced; the limitations note from plan.md §11.5);
   • a leaderboard with a metric selector (Merged by default; Total, Open, Closed), filters (organisation, repository, has-merged, section), cohort scope with a scope badge, the own row pinned, competition ranking, and a stable tie-break.
2. `/app/open-source/[handle]`: a PR table (state chip, title, number, repo and org links through SafeExternalLink, dates, "counts toward readiness" marker), counts grouped by org and repo, and a 12-month activity chart (Recharts; justify the dependency).
3. `/admin/open-source` (campus scope; batch filters) and the HQ equivalent (all campuses). PR disqualification (campus admin own campus, Super Admin all; reason required; audited `pr.disqualify`; the reason is shown to the student on the detail page).
4. A student detail **Open Source** tab (admin and HQ).
5. Register ListDefinitions `oss.leaderboard` and `oss.prs` (CSV through the Phase 8 framework).
Tests:
• AC-OSS-01: counts shown separately; repos and orgs shown;
• AC-OSS-02: the default metric is merged and the scope is the cohort;
• a student cannot see another cohort's leaderboard;
• E2E at 390 px and desktop;
• AUTHZ: disqualification denied to students and other campuses; the export scoped.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 12.6 until AC-OSS-01…03 pass and the scope tests pass.
```

#### Prompt 12.6: Final audit, repair and handoff

```text
[Phase 12 · Prompt 12.6 — FINAL AUDIT, REPAIR & HANDOFF] GitHub integration and Open Source Tracker
Follow prompts.md §0. This is the mandatory audit: verify and repair.
A1 Re-read Phase 12 (P12-AC-1…6) and plan.md §11.5, §12.2.
A2 Inspect the full diff, including migrations.
A3 Verify Prompts 12.2–12.5 with evidence (live verification and sync outputs).
A4 Run DB-CHECKS, CHECKS, E2E and AUTHZ. Run the worker and trigger one real incremental sync.
A5 Trace: verify GitHub → sync → summary → leaderboard → detail → an admin disqualifies a PR → the student sees the reason → HQ changes the policy → reclassification.
A6 Denied: another cohort's leaderboard for a student; cross-campus disqualification; anonymous access to `/app/open-source`; the export for students.
A7 Scan: no access tokens persisted (DB and logs); NULL is not shown as 0; the private-contributions note is present; no TODOs.
A8 Fix and re-run.
A9 Confirm no readiness scoring or directory work was added.
A10 Secrets only in `.env`; the fixtures are sanitised.
A11 Update IMPLEMENTATION_STATUS.md (Phase 12), including the GitHub credential setup per environment.
A12 Update PHASE_HANDOFF.md: the metrics consumed by Phase 16 (`merged_external_verified`, `contributions_365d`).
A13 Only intended changes. No commits.
Gate: PASS only if P12-AC-1…6 are all met. If the credentials or the live test are missing → BLOCKED.
If PASS, end with exactly: "PHASE 12 PASSED — you may start Phase 13 in a new Claude Code chat using its Phase Kickoff prompt."
```

---

### Phase 13: Work items, verification queue and notifications

| | |
|---|---|
| **Purpose** | Students submit their projects, achievements, certificates, hackathons and OSS evidence. Admins verify them. Students are notified of the outcome. |
| **Prerequisites** | Phase 12 PASS. |
| **Scope** | plan.md §5.2–§5.3 (work items), §9.6, §11.7, §11.16 (notifications), §4.3 (work items, private notes); WORK-01…04, CA-03 (without the impact preview, which is Phase 16), PRIV-04; AC-PROF-02, AC-PROF-03, AC-ROLE-07. |
| **Out of scope** | Readiness impact preview (Phase 16), manual platform stats (Phase 14). |
| **Size** | L |

**Acceptance criteria:**

| ID | Criterion |
|---|---|
| P13-AC-1 | The schema follows plan.md §9.6 (`work_item`, `project`, `achievement`, `certificate`, `hackathon_entry`, `oss_evidence`, `oss_program`, `work_review`). `live_url` is NOT NULL and must be https. `verification_url` is NOT NULL. A trigger enforces reviewer ≠ owner. |
| P13-AC-2 | The state machine follows plan.md §11.7, with every legal transition tested and illegal transitions rejected. A correction creates a version linked by `supersedes_id`. Approving it replaces the old version. Rejecting it keeps the old verified version. |
| P13-AC-3 | My Work (`/app/me/work`, `/new?kind=`, `/[id]`): forms per kind, statuses, student-visible reasons, edit and resubmit, withdraw, request correction, and the plan.md §11.2 limits. AC-PROF-02 and AC-PROF-03 pass. |
| P13-AC-4 | Verification queue (`/admin/verification` for the own campus; the HQ equivalent for all): oldest first, with filters and review controls per kind (mentor rating 1–5 with the rubric from settings, `live_link_ok`, `real_users_confirmed`, hackathon level and result, certificate checked). Rejection requires a reason. The private note never appears in a student projection (PRIV-04). Reviewer ≠ owner (AC-ROLE-07). The queue accepts pluggable item kinds, which Phase 14 uses. |
| P13-AC-5 | Notifications: a `notification` table, an in-app list, and email on each decision and correction outcome. |
| P13-AC-6 | The student detail Work, Achievements and Certificates tabs exist. The ListDefinition `verification` is exportable. |
| P13-AC-7 | CHECKS, DB-CHECKS, E2E and AUTHZ pass. |

**Owner inputs:** the mentor rating rubric (OQ-13). The default draft text is labelled "Draft rubric, pending HQ approval". It does not block the phase.

#### Prompt 13.1: Kickoff

```text
[Phase 13 · Prompt 13.1 — KICKOFF] Work items, verification queue and notifications
Follow prompts.md §0. Fresh chat. No code edits in this prompt.
1. Read: prompts.md §0 and the Phase 13 section; IMPLEMENTATION_STATUS.md; PHASE_HANDOFF.md; plan.md §4.3 (work items, private notes rows), §4.5, §6.4, §6.5 (verify work), §9.6, §11.7, §11.16, §17.2 (AC-PROF-02, 03, AC-ROLE-07).
2. Run `git status` and compare with the handoff.
3. Verify Phase 12 PASS by re-running all checks.
4. Restate the scope, P13-AC-1…7, out-of-scope items (impact preview, manual stats), and the files likely to change.
Completion gate: proceed only if Phase 12 is verified PASS.
```

#### Prompt 13.2: Work-item schema, state machine and domain services

```text
[Phase 13 · Prompt 13.2] Work-item schema, state machine and domain services
Follow prompts.md §0.
Precheck (G1): 13.1 READY.
Read: plan.md §9.6 (every table), §11.7 (the state machine and rules).
Implement:
1. Migrations for every §9.6 table, with: `project.live_url` NOT NULL + `CHECK (live_url ~ '^https://')`; `certificate.verification_url` NOT NULL; the `work_item` indexes `(campus_id, status, submitted_at)` and `(student_id, kind, status)`; and a reviewer ≠ owner trigger comparing `reviewer_user_id` with `student.user_id`.
2. `packages/core/work`: a pure state-machine module (transitions and guards) plus DAL services (create draft, submit, withdraw, edit pending or rejected → back to pending, soft-delete non-verified, request correction → new version, approve or reject). Every mutation goes through `action()` with audits (`work.*`). The campus is derived from the student, never from input.
3. Limits: at most 20 projects, 50 achievements and 50 certificates per student. Field limits per plan.md §9.6.
4. Register the work-item fields in the field registry (verified items → members; pending and rejected → self, campus admin, Super Admin; `private_note` → campus admin and Super Admin only; mentor rating → self, campus admin, Super Admin).
Tests: a unit test for every transition (legal and illegal); integration tests for the constraints (a project without a live URL fails; a repo URL is optional) and the correction flow; the reviewer ≠ owner trigger.
Run: CHECKS, DB-CHECKS.
Report in §0.4 format.
Completion gate: do not continue to 13.3 until every transition test and constraint test passes.
```

#### Prompt 13.3: My Work UI

```text
[Phase 13 · Prompt 13.3] My Work UI (/app/me/work) for all kinds, resubmit, withdraw, correction
Follow prompts.md §0.
Precheck (G1): 13.2 deliverables pass.
Read: plan.md §5.3 (`/app/me/work` routes), §6.4 (submit a project, request correction), §11.7 (student forms), §15.4.
Implement:
1. `/app/me/work`: a list grouped by status (verified, in review, needs fixing, drafts) with counts and filters by kind.
2. `/app/me/work/new?kind=project|achievement|certificate|hackathon|oss_evidence|oss_program`: a form per kind. A project requires a live https URL; the repo URL is optional; tech tags ≤ 15. All proof links go through `safeHttpsUrl`. There are no upload inputs.
3. `/app/me/work/[id]`: detail view, student-visible reason, edit and resubmit (pending or rejected), withdraw, delete (non-verified), "Request correction" (verified).
4. Empty, loading and error states. Responsive at 390 px.
Tests: AC-PROF-02 (no live URL → error; no repo URL → saved); AC-PROF-03 (links only; assert no file input exists); E2E submit → edit → withdraw → resubmit; AUTHZ (another student's item → 404).
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 13.4 until AC-PROF-02 and AC-PROF-03 pass in E2E.
```

#### Prompt 13.4: Verification queue, notifications, detail tabs and export

```text
[Phase 13 · Prompt 13.4] Verification queue, review controls, notifications, student detail tabs, export
Follow prompts.md §0.
Precheck (G1): 13.3 deliverables pass.
Read: plan.md §11.7 (admin queue and rules), §6.5 (verify work), §11.16 (notifications), §9.11 (notification), §4.5 (private notes).
Implement:
1. Queue: `/admin/verification` (own campus) and `/hq/verification` (all, with a campus selector). Oldest first. Filters: kind, batch, section, student, status, older than N days. A pluggable `QueueItemKind` registry (render, review controls, decision handler) so that Phase 14 can add "platform stats".
2. Review panel: the submitted fields, proof links (SafeExternalLink, new tab), previous decisions, the student's other items; controls per kind (project: mentor rating 1–5 with the rubric tooltip from setting `review.mentorRubric`, "live link works", "real users confirmed"; hackathon: confirm level and result; certificate: "verification URL checked"). Reject requires a student-visible reason; a private note is optional. The decision records reviewer, time and item version.
3. Rule enforcement: a campus admin who is also the owner cannot review their own item (hidden in the UI and rejected on the server; AC-ROLE-07).
4. Notifications: a migration for `notification`; an in-app list (a bell in MemberShell plus a page); email on decision and on correction outcome, sent through the worker queue.
5. Student detail tabs: Work, Achievements, Certificates (admin and HQ).
6. Register ListDefinition `verification` (CSV).
Tests:
• PRIV-04: the student projection of a review never contains `private_note` (an AUTHZ `forbiddenKeys` row);
• AC-ROLE-07;
• cross-campus queue access → 404;
• E2E: submit → admin verifies → the student sees verified plus a notification;
• E2E: reject → reason shown → edit → back in the queue.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 13.5 until PRIV-04, AC-ROLE-07 and both E2E flows pass.
```

#### Prompt 13.5: Final audit, repair and handoff

```text
[Phase 13 · Prompt 13.5 — FINAL AUDIT, REPAIR & HANDOFF] Work items, verification queue and notifications
Follow prompts.md §0. This is the mandatory audit: verify and repair.
A1 Re-read Phase 13 (P13-AC-1…7) and plan.md §9.6, §11.7.
A2 Inspect the full diff.
A3 Verify Prompts 13.2–13.4 with evidence.
A4 Run DB-CHECKS, CHECKS, E2E and AUTHZ.
A5 Trace every state-machine path through the UI, including a correction that is approved and a correction that is rejected.
A6 Denied: a student editing a verified item directly; a student reading another student's pending item; a campus admin reviewing another campus or their own item; anonymous access to the queue.
A7 Scan: the private note never reaches the student; no upload inputs; no TODOs; empty states for the queue and for My Work.
A8 Fix and re-run.
A9 Confirm no impact preview or manual-stats code was added.
A10 No secrets.
A11 Update IMPLEMENTATION_STATUS.md (Phase 13). Note OQ-13 (rubric) as pending.
A12 Update PHASE_HANDOFF.md: the QueueItemKind API for Phase 14; the verified-item query helpers for Phase 16.
A13 Only intended changes. No commits.
Gate: PASS only if P13-AC-1…7 are all met.
If PASS, end with exactly: "PHASE 13 PASSED — you may start Phase 14 in a new Claude Code chat using its Phase Kickoff prompt."
```

---

### Phase 14: Manual platform stats and programming leaderboards

| | |
|---|---|
| **Purpose** | LeetCode, CodeChef and GFG stats through honest, admin-verified self-reporting. The Programming area with three leaderboards. |
| **Prerequisites** | Phase 13 PASS. |
| **Scope** | plan.md §11.4, §12.4, §12.5, §12.6, §9.5 (`manual_stat_submission`, `coding_metrics_history`); CP-01, 02, 04–08; AC-CP-01…03; OQ-06 default (manual). |
| **Out of scope** | Automated LeetCode and CodeChef adapters (conditional, §15), readiness math. |
| **Size** | M |

**Acceptance criteria:**

| ID | Criterion |
|---|---|
| P14-AC-1 | `manual_stat_submission` exists. Students can update LeetCode (E/M/H, optional contest rating, contests, badge), CodeChef (rating, highest, stars as reported or derived from verified configurable bands, contests, solved) and GFG (solved). Pending values show as "Self-reported · pending". A monthly reminder runs. Manual data is stale after 45 days. |
| P14-AC-2 | A "platform stats" queue kind with a one-click profile link. Verify → `coding_metrics_current` (source manual, `verified_by`, `as_of`). Reject → a reason. Streak, calendar and global rank show "Not available" in manual mode. Automated adapter flags are **off** and documented. |
| P14-AC-3 | `/app/programming` redirects to `/leetcode` (default), with Codeforces and CodeChef tabs. Metrics and columns follow plan.md §11.4. Not-linked students are listed last and unranked. Competition ranking with tie-breaks; the own row is pinned; a scope badge; cohort scope; stale and failed chips; 50 per page. AC-CP-01, AC-CP-02 and AC-CP-03 pass. |
| P14-AC-4 | Admin and HQ leaderboards (`/admin/rankings/[platform]` and the HQ equivalent) with batch and campus filters. ListDefinitions `rankings.leetcode`, `rankings.codeforces` and `rankings.codechef`. A student detail Coding tab. A weekly `coding_metrics_history` capture. |
| P14-AC-5 | CHECKS, DB-CHECKS, E2E and AUTHZ pass. |

#### Prompt 14.1: Kickoff

```text
[Phase 14 · Prompt 14.1 — KICKOFF] Manual platform stats and programming leaderboards
Follow prompts.md §0. Fresh chat. No code edits in this prompt.
1. Read: prompts.md §0 and the Phase 14 section; IMPLEMENTATION_STATUS.md; PHASE_HANDOFF.md (the QueueItemKind API); plan.md §11.4, §12.1 (LeetCode, CodeChef, GFG, HackerRank rows), §12.4–§12.6, §9.5, §4.6 DS-3, §17.2 AC-CP-*.
2. Run `git status` and compare with the handoff.
3. Verify Phase 13 PASS by re-running all checks.
4. Record the OQ-06 status. Default: manual only. If the owner has approved automated LeetCode in writing, STOP and ask how to proceed, because that is conditional work outside this phase (§15).
5. Restate the scope, P14-AC-1…5 and the files likely to change.
Completion gate: proceed only if Phase 13 is verified PASS.
```

#### Prompt 14.2: Manual stat submissions and verification

```text
[Phase 14 · Prompt 14.2] Manual stat submissions (LeetCode/CodeChef/GFG), queue kind, reminders
Follow prompts.md §0.
Precheck (G1): 14.1 READY.
Read: plan.md §12.4, §12.5, §12.6 (`manual_pending` and `manual_verified`), §9.5 (`manual_stat_submission`).
Implement:
1. A migration for `manual_stat_submission` (payload jsonb validated by a per-platform Zod schema, `evidence_url` = the canonical profile URL, status, reviewer, reason).
2. A student "Update stats" flow on `/app/me/profile` for each linked platform:
   • LeetCode: easy, medium, hard (integers ≥ 0), optional contest rating, optional contests attended, optional badge;
   • CodeChef: rating, highest, contests, solved; stars (student-reported; optionally derived from a configurable `codechef.starBands` setting that is seeded ONLY after the bands have been verified against CodeChef's published rating divisions, per G4);
   • GFG: solved.
   Pending values are shown as "Self-reported · pending" and never count toward scoring.
3. A "platform stats" `QueueItemKind` (Phase 13 registry): show the submitted numbers next to a SafeExternalLink to the public profile. Verify → upsert `coding_metrics_current` (source manual, `verified_by`, `as_of`), with the sync state set to `manual_verified`. Reject → a reason plus a notification.
4. Jobs: a monthly reminder notification ("last verified N days ago"); staleness after 45 days uses the setting.
5. Fields the manual mode cannot provide (streak, calendar, global rank) are stored as NULL, with `field_availability` set to `not_available`.
Tests: integration tests for submit → verify → metrics row; reject; pending values excluded from metrics; the stale transition; AUTHZ (a campus admin verifying another campus → 404).
Run: CHECKS, DB-CHECKS, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 14.3 until pending submissions are proven absent from `coding_metrics_current` and verification works end to end.
```

#### Prompt 14.3: Student programming leaderboards

```text
[Phase 14 · Prompt 14.3] Student Programming area (/app/programming/[platform]) — LeetCode default
Follow prompts.md §0.
Precheck (G1): 14.2 deliverables pass.
Read: plan.md §11.4 (the table, shared filters, ranking, display rules, server), §4.6 DS-3, DS-4, §12.6.
Implement:
1. DAL `leaderboard(scope, platform, listQuery)`, one indexed SQL query per platform:
   • LeetCode: problem points E1/M2/H3 by default; sort options contest rating, total solved, hard solved;
   • Codeforces: current rating by default; max rating, solved, contests;
   • CodeChef: current rating by default; highest, stars, solved.
   Competition ranking with the tie-breaks from plan.md §11.4, then a stable student ID. NULL metric → unranked. Not-linked students last with the label "Not linked". Active students only (DS-4). Scope: the student's cohort (batch) unless `leaderboard.studentScope` widens it.
2. `/app/programming` redirects to `/app/programming/leetcode`. Tabs; a scope badge "Your cohort: <campus> · <batch> (N students)"; the own row pinned ("You: #14 of 186"); filters (name, section within the cohort, linked only, exclude stale; platform filters); columns per plan.md §11.4, with "Not available" where the source lacks a field; DataStateBadge per row and in the header; 50 per page.
3. Clicking a row opens a minimal stats drawer for now. The full profile modal arrives in Phase 20 and must replace this drawer, without a dead link in the meantime.
Tests: AC-CP-01 (LeetCode default; tabs independent); AC-CP-02 (NULL never rendered as 0; every state labelled); AC-CP-03 (cohort only; a `?campusId=` or `?batchId=` tamper is ignored or denied); ranking ties; E2E at 390 px and desktop; AUTHZ.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 14.4 until AC-CP-01…03 pass.
```

#### Prompt 14.4: Admin and HQ leaderboards, exports, Coding tab, history capture

```text
[Phase 14 · Prompt 14.4] Admin/HQ rankings, ranking exports, student detail Coding tab, weekly history capture
Follow prompts.md §0.
Precheck (G1): 14.3 deliverables pass.
Read: plan.md §5.4 (`/admin/rankings/[platform]`), §11.4, §14.2, §9.5 (`coding_metrics_history`).
Implement:
1. `/admin/rankings/[platform]` (campus scope, batch filter) and `/hq/rankings/[platform]` (campus and batch filters; all campuses), reusing the 14.3 DAL with the admin and Super-Admin audiences.
2. ListDefinitions `rankings.leetcode`, `rankings.codeforces`, `rankings.codechef` (CSV; full filtered set).
3. A student detail **Coding** tab: per-platform cards with metrics, source (api or manual), verifier, as_of and data state.
4. A weekly job writing `coding_metrics_history` rows (idempotent per student, platform and week).
Tests: export row counts match the filters; campus-admin scope; the history job is idempotent; AUTHZ.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 14.5 until the exports, scope and history tests pass.
```

#### Prompt 14.5: Final audit, repair and handoff

```text
[Phase 14 · Prompt 14.5 — FINAL AUDIT, REPAIR & HANDOFF] Manual platform stats and programming leaderboards
Follow prompts.md §0. This is the mandatory audit: verify and repair.
A1 Re-read Phase 14 (P14-AC-1…5) and plan.md §11.4, §12.4–§12.6.
A2 Inspect the full diff.
A3 Verify Prompts 14.2–14.4 with evidence.
A4 Run DB-CHECKS, CHECKS, E2E and AUTHZ.
A5 Trace: a student self-reports LeetCode → the admin verifies → the leaderboard updates → the CSV export; a Codeforces row comes from the API; a stale manual row is shown as stale.
A6 Denied: a student viewing another cohort; a campus admin on another campus; anonymous access; a student exporting.
A7 Scan: no automated LeetCode or CodeChef requests anywhere (`rg -n "leetcode.com/graphql|codechef.com/api"`); NULL is never 0; no TODOs.
A8 Fix and re-run.
A9 Confirm no readiness math or directory work was added.
A10 No secrets.
A11 Update IMPLEMENTATION_STATUS.md (Phase 14). Note the OQ-06 status.
A12 Update PHASE_HANDOFF.md: the metric fields consumed by Phase 16.
A13 Only intended changes. No commits.
Gate: PASS only if P14-AC-1…5 are all met.
If PASS, end with exactly: "PHASE 14 PASSED — you may start Phase 15 in a new Claude Code chat using its Phase Kickoff prompt."
```

---

### Phase 15: Academic records and assessment scores

| | |
|---|---|
| **Purpose** | Super-Admin-only academic data, and admin-entered readiness assessments, with complete auditing. |
| **Prerequisites** | Phase 14 PASS. |
| **Scope** | plan.md §9.8, §11.9, §11.10, §14.1.3, §14.1.4, §4.5 (academic tiers); ACAD-01…02, HQ-04, RDY-02, IMP-02, PROF-05 (academic part); AC-ROLE-05 (academic), AC-ROLE-06 (edit part), AC-RDY-07, AC-RDY-08, AC-IMP-03; OQ-21 default (campus admins may enter assessments). |
| **Out of scope** | Readiness computation (Phase 16). |
| **Size** | L |

**Acceptance criteria:**

| ID | Criterion |
|---|---|
| P15-AC-1 | The schema follows plan.md §9.8. `assessment_type` is seeded by `seed:prod-bootstrap` with the plan.md §10.2 maxima and areas. `assessment_score` has `UNIQUE(student_id, assessment_type_id, assessed_on)`. CHECK constraints enforce ranges. |
| P15-AC-2 | `/hq/academics` grid: campus → batch → view (Summary / Semester n / MST-UT); keyboard navigation; paste; cell validation; a diff review; save in one transaction under `requireFreshAuth`; a per-cell audit (old, new, editor, source); a history drawer. |
| P15-AC-3 | Academic import (summary, semester and MST/UT contracts) through the Phase 9 pipeline, Super Admin only. Academic columns in the student import are accepted only for the Super Admin. A campus admin's file with academic columns is rejected (AC-IMP-03). |
| P15-AC-4 | Assessment entry grid: `/admin/assessments` when setting `assessments.campusAdminEntry` is true (default, OQ-21), and `/hq/assessments`. Upsert by day; the latest date is used; `max_score_at_entry`; an import contract. AC-RDY-07 passes. |
| P15-AC-5 | Visibility: the student detail Academic summary tab is tiered (staff titles: summary; student-officer titles: hidden by default; Super Admin: full). Students see their own academic record read-only. Other students never see it. |
| P15-AC-6 | Enforcement: every academic mutation called as a campus admin returns 403 and changes no rows (AC-ROLE-05 academic part, AC-RDY-08). AUTHZ rows exist. |
| P15-AC-7 | CHECKS, DB-CHECKS, E2E and AUTHZ pass. |

#### Prompt 15.1: Kickoff

```text
[Phase 15 · Prompt 15.1 — KICKOFF] Academic records and assessment scores
Follow prompts.md §0. Fresh chat. No code edits in this prompt.
1. Read: prompts.md §0, §3 D-7 and the Phase 15 section; IMPLEMENTATION_STATUS.md; PHASE_HANDOFF.md (the import pipeline API); plan.md §3.2 CR-02, CR-14, CR-15; §4.3 (academic and assessment rows); §4.5; §9.8; §13.2 (`assessmentMax`); §11.9; §11.10; §14.1.3; §14.1.4; §17.2 (AC-ROLE-05/06, AC-RDY-07/08, AC-IMP-03).
2. Run `git status` and compare with the handoff.
3. Verify Phase 14 PASS by re-running all checks.
4. Record OQ-21 (default: campus admins may enter assessments) and OQ-11 (students see their own academics: yes). Neither blocks.
5. Restate the scope, P15-AC-1…7 and the files likely to change.
Completion gate: proceed only if Phase 14 is verified PASS.
```

#### Prompt 15.2: Academic schema, HQ marks grid and audit

```text
[Phase 15 · Prompt 15.2] Academic schema and Super-Admin marks grid (/hq/academics) with per-cell audit
Follow prompts.md §0.
Precheck (G1): 15.1 READY.
Read: plan.md §9.8 (academic_profile, semester_result, internal_assessment), §11.9, §14.3 (academic audits).
Implement:
1. Migrations for `academic_profile`, `semester_result` and `internal_assessment`, with every CHECK and UNIQUE constraint from plan.md §9.8.
2. Super-Admin-only DAL and actions (no campus-admin policy path exists).
3. `/hq/academics`: pick a campus, a batch and a view (Summary: 10th %, 12th %, CGPA, active backlogs, attendance %; Semester n SGPA; MST/UT for a semester). A grid with a sticky roll and name column, arrow, Enter and Tab navigation, paste from a spreadsheet, cell validation (pct 0–100 with 2 decimals; SGPA and CGPA 0–10; backlogs an integer ≥ 0; MST/UT within 0 and max), highlighted changed cells, **Review changes** (old → new), and **Save** in one transaction with `requireFreshAuth(15)`.
4. Audit: one `academic.*` row per changed value `{student, field, old, new, editor, at, source: grid}`. A per-student history drawer.
5. Readiness recompute is not wired yet. Leave a typed hook for Phase 16 with no fake behaviour.
Tests: validation cases; a transactional save (one invalid cell → nothing saved); an audit row per change; E2E grid edit with keyboard only; AUTHZ (campus admin, student and anonymous all denied every academic action).
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 15.3 until the transactional save, the per-cell audit and the AUTHZ denials pass.
```

#### Prompt 15.3: Academic bulk import

```text
[Phase 15 · Prompt 15.3] Academic bulk import (Super Admin) and academic columns in student import
Follow prompts.md §0.
Precheck (G1): 15.2 deliverables pass.
Read: plan.md §14.1.3, §14.1.2 (academic columns row), §14.1.1.
Implement:
1. Import contracts on the Phase 9 pipeline: Summary (`roll_no, tenth_pct, twelfth_pct, cgpa, active_backlogs, attendance_pct`), Semester (`roll_no, semester_no, sgpa`), MST/UT (`roll_no, semester_no, kind, sequence, subject?, score, max_score, held_on`). Campus and batch come from the UI. The diff preview shows old → new per cell.
2. `/hq/academics/import`: upload → preview → confirm (`requireFreshAuth`) → apply in one transaction → a per-change audit (source import).
3. The student import accepts the academic columns only when the importer is a Super Admin. A campus admin's file is rejected at header validation (keep the Phase 9 message, now stating "Super Admin only").
Tests: AC-IMP-03; a preview diff; all-or-nothing apply; an audit per change; AUTHZ.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 15.4 until AC-IMP-03 and the all-or-nothing tests pass.
```

#### Prompt 15.4: Assessment types, entry grid and import

```text
[Phase 15 · Prompt 15.4] Assessment types, score entry (upsert by day), assessment import
Follow prompts.md §0.
Precheck (G1): 15.3 deliverables pass.
Read: plan.md §9.8 (assessment_type, assessment_score), §11.10, §14.1.4, §13.2 (`assessmentMax`).
Implement:
1. Migrations for `assessment_type` and `assessment_score` (`UNIQUE(student_id, assessment_type_id, assessed_on)`; an index for the latest score). `seed:prod-bootstrap` upserts the 9 types with the plan.md maxima and areas (aptitude 50, mock_interview 10, group_discussion 10, dsa 100, os 40, dbms 40, cn 40, oop 40, system_design 10).
2. A setting `assessments.campusAdminEntry` (default true; HQ-editable).
3. Entry grid: `/admin/assessments` (own campus; hidden and denied when the setting is false) and `/hq/assessments` (all). Pick a batch, a type and a date, then enter scores (0 to `max_score`). Saving again on the same day UPDATES the row; other dates form history. The latest score is chosen by `assessed_on` desc, then `updated_at`. `max_score_at_entry` is stored. HQ can edit `max_score` for future entries only.
4. Assessment import (`roll_no, assessment_code, assessed_on, score`) using the same rules.
5. Audit `assessment.upsert` and `assessment.delete`.
Tests: AC-RDY-07 (same day → one row updated; a different date → history; the latest is used); the setting on and off; normalisation with a changed `max_score`; AUTHZ (a campus admin on another campus → 404; a student denied).
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 15.5 until AC-RDY-07 passes and the setting gating works.
```

#### Prompt 15.5: Academic visibility tiers and enforcement

```text
[Phase 15 · Prompt 15.5] Academic summary tab (title tiers), student own academic view, enforcement suite
Follow prompts.md §0.
Precheck (G1): 15.4 deliverables pass.
Read: plan.md §4.5 (the academic rows), §3.2 CR-09, §11.9 (read access), §17.2 (AC-ROLE-05/06, AC-RDY-08).
Implement:
1. Register the academic fields in the field registry: summary (CGPA, backlog count, attendance %) → self, campus-admin staff, Super Admin; detail (SGPA per semester, MST/UT, 10th and 12th) → self and Super Admin only; student-officer titles see neither by default. HQ can narrow this later in Phase 20.
2. A student detail **Academic summary** tab (admin: read-only, tiered by title; HQ: full, with a link to the grid). No edit controls are rendered for campus admins.
3. Students: a read-only "Academic record (managed by Mirai HQ)" section on `/app/me/profile`.
4. An enforcement test suite: call EVERY academic and assessment-max mutation as `caG` and `presG` → 403 and no DB change (AC-ROLE-05 academic part, AC-RDY-08); `stuG2` cannot read `stuG1`'s academics; `presG` sees no academic summary for classmates by default.
Tests: as above, plus E2E (a staff campus admin sees the summary; a President does not); AUTHZ `forbiddenKeys` for each audience.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 15.6 until the enforcement suite passes completely.
```

#### Prompt 15.6: Final audit, repair and handoff

```text
[Phase 15 · Prompt 15.6 — FINAL AUDIT, REPAIR & HANDOFF] Academic records and assessment scores
Follow prompts.md §0. This is the mandatory audit: verify and repair.
A1 Re-read Phase 15 (P15-AC-1…7) and plan.md §9.8, §11.9, §11.10, §14.1.3–§14.1.4, §4.5.
A2 Inspect the full diff.
A3 Verify Prompts 15.2–15.5 with evidence.
A4 Run DB-CHECKS (including `seed:prod-bootstrap` creating the 9 assessment types), CHECKS, E2E and AUTHZ.
A5 Trace: HQ enters marks in the grid and through import; a campus admin enters an aptitude score twice on the same day (one row), then on another date (history); a student views their own record.
A6 Denied: every academic mutation by a campus admin or President; cross-campus assessment entry; a student reading another student's academics; anonymous access.
A7 Scan: no academic edit UI in `/admin`; every academic change audited with old and new values; no TODOs.
A8 Fix and re-run.
A9 Confirm no readiness computation was added (only typed hooks).
A10 No real academic data in fixtures.
A11 Update IMPLEMENTATION_STATUS.md (Phase 15). Note OQ-21 and OQ-11.
A12 Update PHASE_HANDOFF.md: the input queries for Phase 16 (latest assessment per type, CGPA, MST/UT window).
A13 Only intended changes. No commits.
Gate: PASS only if P15-AC-1…7 are all met.
If PASS, end with exactly: "PHASE 15 PASSED — you may start Phase 16 in a new Claude Code chat using its Phase Kickoff prompt."
```

---

### Phase 16: Readiness engine, configuration and ranks

| | |
|---|---|
| **Purpose** | One deterministic, versioned, explainable readiness engine, with recompute, ranks and a verification impact preview. |
| **Prerequisites** | Phase 15 PASS. |
| **Scope** | plan.md §13.1–§13.6, §9.9 (`scoring_config_version`, `readiness_score_current`), §11.7 (impact preview), §8.3 (readiness jobs); RDY-01, 03, 04, part of 05 (ranks); CA-03 (impact preview); AC-RDY-01…05, AC-OSS-04; OQ-13 defaults. |
| **Out of scope** | Dashboard UI and snapshots (Phase 17). |
| **Size** | L |

**Acceptance criteria:**

| ID | Criterion |
|---|---|
| P16-AC-1 | `packages/core/scoring` is pure and implements plan.md §13.2–§13.3 **exactly**: integer tenths, half-up rounding, an explanation output, and a next-step rules table. Golden tests include **RDY-GOLD-01 = 61.3** and every edge case in plan.md §13.3 (Year 1 without CGPA, the backlog floor, each missing input, the GSoC override, weight changes, totals of 49.9, 50.0, 69.9 and 70.0, half-up rounding). AC-RDY-01 passes. |
| P16-AC-2 | The Zod config schema (weights sum to 100, shares to 1, band low < high, ready > almost, maxima > 0); the `scoring_config_version` table, with v1 seeded by prod-bootstrap. HQ config UI: list, duplicate as draft, editor with a running total, preview (distribution and category changes), activate with `requireFreshAuth`, audit. Campus admins have a read-only view. AC-RDY-04 passes. |
| P16-AC-3 | The input loaders apply the verified-only rules (plan.md §13.1). `readiness_score_current`. `recompute.student` (60 s debounce, singleton, `input_hash` short-circuit), `recompute.all` (nightly and on activation), and ranks via window functions (batch, campus, MSOT, plus sizes; competition ranking; active students only). AC-OSS-04 passes. |
| P16-AC-4 | Every input-changing action enqueues a recompute: verification decisions, assessment upserts, academic saves, sync results, PR reclassification, GitHub verify and unlink, manual-stat verification. |
| P16-AC-5 | The impact preview in the verification queue matches the score change once the item is verified (AC-RDY-02). Category thresholds apply after activation (AC-RDY-05). |
| P16-AC-6 | CHECKS, DB-CHECKS, E2E and AUTHZ pass. |

#### Prompt 16.1: Kickoff

```text
[Phase 16 · Prompt 16.1 — KICKOFF] Readiness engine, configuration and ranks
Follow prompts.md §0 (G16: never alter formulas to simplify). Fresh chat. No code edits in this prompt.
1. Read in full: prompts.md §0 and the Phase 16 section; IMPLEMENTATION_STATUS.md; PHASE_HANDOFF.md (the input queries from Phases 12–15); plan.md §13 (ALL subsections, including the worked example), §9.9, §11.7 (impact preview), §8.3 (readiness jobs), §4.6 DS-4, §17.2 (AC-RDY-01…05, AC-OSS-04).
2. Run `git status` and compare with the handoff.
3. Verify Phase 15 PASS by re-running all checks.
4. Record OQ-13: the v1 defaults are used until HQ changes them.
5. Restate the scope, P16-AC-1…6 and the files likely to change.
Completion gate: proceed only if Phase 15 is verified PASS.
```

#### Prompt 16.2: Pure scoring engine and golden tests

```text
[Phase 16 · Prompt 16.2] Pure scoring engine + config schema + golden tests
Follow prompts.md §0.
Precheck (G1): 16.1 READY.
Read: plan.md §13.1, §13.2 (default config JSON), §13.3 (the formulas table, category rule, worked example and golden-suite list).
Implement in `packages/core/scoring` (no I/O; no clock; "as of" date passed in):
1. Types: `ScoringInputs` (per area: CGPA, MST/UT records, backlogs, year, verified LeetCode E/M/H, verified GFG solved, platform ratings with source states, latest assessments with max-at-entry, verified projects with ratings and flags, contributions_365d, merged_external_verified, verified OSS programs, verified hackathons) and `ScoringConfig` (a Zod schema with every validation rule from plan.md §13.2).
2. `computeReadiness(inputs, config) → { areas (7, in tenths and display values), total, category, explanation: per component raw → normalised → marks/max, missing reasons, nextSteps[] }`. Use integer tenths or a decimal library, half-up rounding per area, total = the sum of the rounded areas, then the category from the thresholds.
3. A next-step rules table producing concrete actions with the potential gain (e.g. "Take the DBMS assessment: up to +2.6"), ranked by `(weight − score) × actionability`, top 3.
4. Golden tests: **RDY-GOLD-01 (expected per-area 10.8 / 12.6 / 10.3 / 8.7 / 4.0 / 7.5 / 7.4; total 61.3; Almost)** and every case in the plan.md §13.3 golden-suite list. Also property tests: each area stays within [0, weight]; the total stays within [0, 100]; the result is deterministic.
Run: CHECKS.
Report in §0.4 format, with the golden-test table of expected and actual values.
Completion gate: do not continue to 16.3 until RDY-GOLD-01 and every edge case pass exactly. Any mismatch means the code is wrong, not plan.md (G16).
```

#### Prompt 16.3: Config versions and the HQ configuration UI

```text
[Phase 16 · Prompt 16.3] scoring_config_version persistence and HQ config UI (/hq/readiness/config)
Follow prompts.md §0.
Precheck (G1): 16.2 deliverables pass.
Read: plan.md §9.9 (`scoring_config_version`), §13.6, §6.6 (change scoring).
Implement:
1. A migration for `scoring_config_version` (partial unique on active). `seed:prod-bootstrap` upserts v1 = the plan.md §13.2 defaults as the active version.
2. `/hq/readiness/config`: the version list (status, author, activated at, note); "Duplicate as draft"; an editor (weight inputs with a running total that blocks saving unless it is 100; sub-share editors; rating bands; assessment maxima (read from the assessment types); thresholds; staleness), with inline Zod errors.
3. Preview: run the engine over current inputs (a sample synchronously, all students as a job) and show the distribution and the category movements (e.g. "31 Almost→Ready").
4. Activate: `requireFreshAuth`; audit `scoring.config_activate`; retire the previous version; enqueue `recompute.all` (wired in 16.4).
5. Campus admins get a read-only view of the active weights at `/admin/readiness/config`. Every edit action is denied to them.
Tests: AC-RDY-04 (a total ≠ 100 cannot be saved, in UI and server); activation produces exactly one active version; AUTHZ.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 16.4 until AC-RDY-04 passes and activation is audited.
```

#### Prompt 16.4: Input loaders, recompute jobs and ranks

```text
[Phase 16 · Prompt 16.4] Verified-only input loaders, readiness_score_current, recompute jobs, ranks
Follow prompts.md §0.
Precheck (G1): 16.3 deliverables pass.
Read: plan.md §13.1 (verified-only table), §13.4, §13.5, §9.9 (`readiness_score_current`), §4.6 DS-4.
Implement:
1. A migration for `readiness_score_current`, with the indexes from plan.md §9.9.
2. `loadScoringInputs(studentId, asOf)`, applying plan.md §13.1 exactly:
   • work items: verified only;
   • platform stats: api `ok` or `stale`, or `manual_verified`; `manual_pending` = 0;
   • PRs: qualifying AND merged AND external AND verified account AND not disqualified;
   • academics and assessments: official records; the MST/UT window from config.
3. Jobs: `readiness.recompute.student` (debounce 60 s, singleton per student, `input_hash` short-circuit), `readiness.recompute.all` (nightly 02:30 IST, and on config activation), `readiness.ranks` (debounce 5 min; a single SQL statement with window functions for batch, campus and MSOT rank and size, plus an MSOT rank within the year; competition ranking; active students only).
4. A "Scores updating…" flag while `recompute.all` runs.
Tests: AC-OSS-04 (only merged, external, verified-account PRs count); loader tests for each verified-only rule; the ranks SQL with ties and inactive students excluded; the `input_hash` short-circuit.
Run: CHECKS, DB-CHECKS.
Report in §0.4 format.
Completion gate: do not continue to 16.5 until AC-OSS-04 and the loader and ranks tests pass.
```

#### Prompt 16.5: Recompute triggers and verification impact preview

```text
[Phase 16 · Prompt 16.5] Recompute triggers across modules and verification impact preview
Follow prompts.md §0.
Precheck (G1): 16.4 deliverables pass.
Read: plan.md §13.5 (event-driven triggers), §11.7 (impact preview), §6.5.
Implement:
1. Replace every typed hook left by Phases 12–15 with real enqueues of `readiness.recompute.student`: verification decisions and correction approvals, manual-stat verification, assessment upserts and deletes, academic grid and import saves, GitHub sync completion and PR reclassification, GitHub verify and unlink, Codeforces sync results.
2. Impact preview in the Phase 13 queue: the server runs `computeReadiness` with the reviewed item treated as verified and shows the area and total change ("Projects & GitHub 9.8 → 12.4 (+2.6); total 58.1 → 60.7 → crosses into 'Almost'").
Tests: AC-RDY-02 (pending → no score change; verify → the change equals the previewed delta); a trigger test for each source (an integration test asserting a job is enqueued); AC-RDY-05 (threshold changes apply after activation).
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 16.6 until AC-RDY-02 and AC-RDY-05 pass and every trigger has a test.
```

#### Prompt 16.6: Final audit, repair and handoff

```text
[Phase 16 · Prompt 16.6 — FINAL AUDIT, REPAIR & HANDOFF] Readiness engine, configuration and ranks
Follow prompts.md §0. This is the mandatory audit: verify and repair.
A1 Re-read Phase 16 (P16-AC-1…6) and ALL of plan.md §13.
A2 Inspect the full diff.
A3 Verify Prompts 16.2–16.5 with evidence (the golden-test output).
A4 Run DB-CHECKS, CHECKS, E2E and AUTHZ. Run the worker and execute `recompute.all` on the DEMO data, then check the timing.
A5 Trace: a student's project is verified → recompute → the score changes by the previewed amount; HQ edits the weights → preview → activate → `recompute.all` → ranks updated.
A6 Denied: a campus admin editing or activating the config; a student reading another student's score; `msot_rank` present in any student-audience DTO (it must not be, unless the setting allows it).
A7 Scan: no scoring formulas duplicated outside `packages/core/scoring` (`rg -n "0\.7|0\.3|/ 400|/ 300" apps packages --glob '!**/scoring/**'` and review); no TODOs.
A8 Fix and re-run.
A9 Confirm no dashboard or snapshot UI was added.
A10 No secrets.
A11 Update IMPLEMENTATION_STATUS.md (Phase 16). Note OQ-13 defaults are in use.
A12 Update PHASE_HANDOFF.md: the engine API, the explanation shape for the dashboard, the rank fields per audience.
A13 Only intended changes. No commits.
Gate: PASS only if P16-AC-1…6 are all met.
If PASS, end with exactly: "PHASE 16 PASSED — you may start Phase 17 in a new Claude Code chat using its Phase Kickoff prompt."
```

---

### Phase 17: Student dashboard and quarterly snapshots

| | |
|---|---|
| **Purpose** | Students see their readiness and how to improve it. HQ freezes quarterly snapshots. Admins see campus readiness. |
| **Prerequisites** | Phase 16 PASS. |
| **Scope** | plan.md §11.8, §13.7, §9.9 (`readiness_snapshot`, `readiness_snapshot_row`), §5.3 (`/app`, `/app/me/readiness`), §5.4 (`/admin/readiness`); RDY-05, RDY-06, DASH-01; AC-RDY-03 (display), AC-RDY-06; OQ-14 default (manual snapshots with reminders). |
| **Out of scope** | Campus overview (Phase 21), HQ reports (Phase 22), PDF (Phase 23). |
| **Size** | M |

**Acceptance criteria:**

| ID | Criterion |
|---|---|
| P17-AC-1 | `/app` overview: score out of 100, category chip, "#n of N in your cohort", change since the last snapshot, a 7-area breakdown (components, missing items, cohort average), the top 3 next steps with deep links, a work summary, test coverage (9 types), profile completion and recent activity. New ScoreRing and AreaBar components. No `msot_rank` unless the setting allows it. |
| P17-AC-2 | `/app/me/readiness` detail page with a snapshot timeline. Missing inputs show a missing-state text and score 0 (AC-RDY-03, display part). |
| P17-AC-3 | Snapshots: a label matching `^\d{4}-Q[1-4]$` and unique; a create job (`recompute.all`, then a `REPEATABLE READ` freeze recording the config version); immutable (hide only, audited); browse; compare (a movement matrix by campus, batch and category); the ListDefinition `snapshot`; a quarter-end reminder on `/hq`; students see their deltas; a config-version change is labelled. AC-RDY-06 passes. |
| P17-AC-4 | The admin student detail Readiness tab. `/admin/readiness`: distribution, batch split, and a list with a category filter plus the `readiness` export. |
| P17-AC-5 | CHECKS, DB-CHECKS, E2E and AUTHZ pass. |

#### Prompt 17.1: Kickoff

```text
[Phase 17 · Prompt 17.1 — KICKOFF] Student dashboard and quarterly snapshots
Follow prompts.md §0. Fresh chat. No code edits in this prompt.
1. Read: prompts.md §0 and the Phase 17 section; IMPLEMENTATION_STATUS.md; PHASE_HANDOFF.md (the engine and explanation API); plan.md §5.3, §5.4, §11.8, §13.4, §13.7, §9.9, §17.2 (AC-RDY-03, 06).
2. Run `git status` and compare with the handoff.
3. Verify Phase 16 PASS by re-running all checks, including the golden tests.
4. Restate the scope, P17-AC-1…5 and the files likely to change.
Completion gate: proceed only if Phase 16 is verified PASS.
```

#### Prompt 17.2: Student dashboard and readiness page

```text
[Phase 17 · Prompt 17.2] Student dashboard (/app) and readiness detail (/app/me/readiness)
Follow prompts.md §0.
Precheck (G1): 17.1 READY.
Read: plan.md §11.8 (every bullet), §13.4 (visibility), §15.1, §15.3, §15.4.
Implement:
1. ScoreRing and AreaBar components (accessible: a text equivalent, no colour-only meaning) added to the design system, with tests.
2. `/app` (replaces the Phase 6 minimal home): the overview card (score, category chip with icon plus text, "Rank #n of N in your cohort", change since the previous snapshot, or "No snapshot yet"); a breakdown (7 AreaBars expandable to components, missing-item text and a cohort-average marker); "Where you can gain the most" (the top 3 from `nextSteps`, each with a deep link to the real route: take a test (information only, since tests are admin-entered), submit a project → `/app/me/work/new?kind=project`, link Codeforces → `/app/me/profile`, and so on); a work summary (verified, in review, needs fixing, with links); test coverage (9 types with the latest score and date, or "Not attempted"); profile completion; recent activity (own notifications and decisions).
3. `/app/me/readiness`: full component tables and a snapshot timeline (empty state until snapshots exist).
4. A student DTO projector: own scores, cohort rank and size, cohort average. `campus_rank` and `msot_rank` are excluded unless the setting allows them.
Tests: AC-RDY-03 display (each missing input shows text and 0); DTO `forbiddenKeys` (`msot_rank`); E2E at 390 px and desktop; every deep link resolves (no dead links).
Run: CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 17.3 until the DTO privacy tests and the no-dead-link E2E pass.
```

#### Prompt 17.3: Quarterly snapshots

```text
[Phase 17 · Prompt 17.3] Quarterly snapshots (create/freeze, browse, compare, export, student deltas)
Follow prompts.md §0.
Precheck (G1): 17.2 deliverables pass.
Read: plan.md §13.7, §9.9 (snapshot tables), §19.2 (config change mid-quarter).
Implement:
1. Migrations for `readiness_snapshot` (label CHECK and UNIQUE, status) and `readiness_snapshot_row` (PK `(snapshot_id, student_id)`).
2. `/hq/readiness/snapshots`: New (label plus note; `requireFreshAuth`) → job `readiness.snapshot`: `recompute.all` with the active config, then ONE `REPEATABLE READ` transaction copying every active student's scores, category, ranks, sizes, campus, batch and section with the config version, then status complete. Snapshots are immutable: no update action; "hide" only (audited `snapshot.hide`).
3. Browse a snapshot (filters by campus, batch, category). Compare two snapshots (a movement matrix and per-campus and per-batch deltas, labelled "scoring rules changed" when the versions differ). A quarter-end reminder banner on `/hq` (31 Mar, 30 Jun, 30 Sep, 31 Dec).
4. Students: the delta since the previous snapshot on `/app` and the timeline on `/app/me/readiness`, in cohort context only.
5. Register ListDefinition `snapshot` (CSV).
Tests: AC-RDY-06 (freeze, immutability, config version recorded, student delta); the label validation; a concurrency test (writes during the freeze do not leak in); AUTHZ (snapshot creation by HQ only).
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 17.4 until AC-RDY-06 passes.
```

#### Prompt 17.4: Admin readiness views and exports

```text
[Phase 17 · Prompt 17.4] Admin readiness tab, /admin/readiness, readiness export
Follow prompts.md §0.
Precheck (G1): 17.3 deliverables pass.
Read: plan.md §5.4 (`/admin/readiness`), §4.3 (readiness rows), §11.11 (readiness panel context).
Implement:
1. A student detail **Readiness** tab (admin: score, breakdown, batch and campus ranks; HQ: plus the MSOT rank).
2. `/admin/readiness` (campus scope): a distribution chart, the batch split of Ready, Almost and Needs Work, and a list filtered by category and batch with a "missing inputs" indicator. The HQ equivalent across campuses.
3. Register ListDefinition `readiness` (CSV).
Tests: scope (a campus admin sees only their campus); export counts; AUTHZ.
Run: CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 17.5 until the scope and export tests pass.
```

#### Prompt 17.5: Final audit, repair and handoff

```text
[Phase 17 · Prompt 17.5 — FINAL AUDIT, REPAIR & HANDOFF] Student dashboard and quarterly snapshots
Follow prompts.md §0. This is the mandatory audit: verify and repair.
A1 Re-read Phase 17 (P17-AC-1…5) and plan.md §11.8, §13.7.
A2 Inspect the full diff.
A3 Verify Prompts 17.2–17.4 with evidence.
A4 Run DB-CHECKS, CHECKS, E2E and AUTHZ.
A5 Trace: a DEMO student's dashboard → act on a next step → verification → the score changes; HQ creates snapshot 2026-Q4 → the student sees the delta; compare two snapshots.
A6 Denied: a student viewing another student's readiness; a campus admin creating a snapshot; snapshot editing by anyone.
A7 Scan: dead links on the dashboard; colour-only categories; missing empty states (no snapshot, no work); TODOs.
A8 Fix and re-run.
A9 Confirm no reports or PDF work was added.
A10 No secrets.
A11 Update IMPLEMENTATION_STATUS.md (Phase 17). Note OQ-14 (snapshot schedule owner).
A12 Update PHASE_HANDOFF.md.
A13 Only intended changes. No commits.
Gate: PASS only if P17-AC-1…5 are all met.
If PASS, end with exactly: "PHASE 17 PASSED — you may start Phase 18 in a new Claude Code chat using its Phase Kickoff prompt."
```

---

### Phase 18: Opportunities (manual)

| | |
|---|---|
| **Purpose** | A complete, members-only opportunities portal with manual admin management. |
| **Prerequisites** | Phase 17 PASS. |
| **Scope** | plan.md §11.6 (excluding imports), §9.7 (`opportunity`, `opportunity_target_campus`, `opportunity_bookmark`), §5.3 (opportunity routes), §5.4 and §5.5 (opportunity admin routes); OPP-01…05, the manual and expiry parts of OPP-06; AC-OPP-01…03, 05, 06, and the archive part of AC-OPP-04. |
| **Out of scope** | `opportunity_source`, `opportunity_candidate`, adapters, the review queue and deduplication of imports (§13). |
| **Size** | M |

**Acceptance criteria:**

| ID | Criterion |
|---|---|
| P18-AC-1 | The schema follows plan.md §9.7 for the three tables. Source-related columns stay nullable (`origin = 'manual'` only now). Validation follows plan.md §11.6 (admin CRUD rules). |
| P18-AC-2 | Admin CRUD: campus admins work on their own campus only (targets fixed); HQ has a target picker (one, several, all). Draft, publish, archive and delete. Creator and updater are shown. Audited. AC-OPP-02 and AC-OPP-03 pass. |
| P18-AC-3 | The student portal: 5 tabs; cards (deadline countdown, compensation formatting, mode and location, eligibility summary, skills); a detail page with attribution and Apply (SafeExternalLink); bookmarks and a saved page; every filter in plan.md §11.6 (age typed in but never stored); keyword search (FTS plus trigram); the default shows open and upcoming items sorted by deadline; "Matches my profile" uses roster fields only (AC-OPP-06). AC-OPP-01 passes. Anonymous access is denied (AC-OPP-05). |
| P18-AC-4 | An hourly lifecycle job: upcoming, open, closing soon (≤ 7 days, a setting), closed; auto-archive after 14 days (a setting); listings without a deadline flagged after 60 days. AC-OPP-04 (archive part) passes. The ListDefinition `opportunities` is exportable. |
| P18-AC-5 | CHECKS, DB-CHECKS, E2E and AUTHZ pass. **No ingestion code exists.** |

#### Prompt 18.1: Kickoff

```text
[Phase 18 · Prompt 18.1 — KICKOFF] Opportunities (manual)
Follow prompts.md §0 (G11: no automated ingestion). Fresh chat. No code edits in this prompt.
1. Read: prompts.md §0, §3 D-4, the Phase 18 section and §13; IMPLEMENTATION_STATUS.md; PHASE_HANDOFF.md; plan.md §5.3–§5.5 (opportunity routes), §6.4 (find opportunities), §6.5 (post an opportunity), §9.7, §11.6, §17.2 (AC-OPP-*).
2. Run `git status` and compare with the handoff.
3. Verify Phase 17 PASS by re-running all checks.
4. Owner input: the program, degree and branch lists for eligibility (dev uses the DEMO program). This does not block.
5. Restate the scope, P18-AC-1…5, the out-of-scope ingestion items, and the files likely to change.
Completion gate: proceed only if Phase 17 is verified PASS.
```

#### Prompt 18.2: Opportunity schema and admin CRUD with targeting

```text
[Phase 18 · Prompt 18.2] Opportunity schema, validation, admin CRUD with campus targeting
Follow prompts.md §0.
Precheck (G1): 18.1 READY.
Read: plan.md §9.7 (`opportunity`, `opportunity_target_campus`, `opportunity_bookmark`), §11.6 (admin CRUD and validation), §4.3 (opportunities row), §4.6 DS-2.
Implement:
1. Migrations for the three tables, with every listed field, index (including GIN skills, trigram on title and organiser, and a tsvector column) and constraint. `origin` is limited to `manual` by a CHECK for now (§13 will widen it). Source columns stay nullable.
2. Zod validation: `apply_url` https; `deadline_at ≥ opens_at`; `comp_min ≤ comp_max`; a currency when any amount is set; age range 14–100; internships and jobs require mode and compensation status; the gender eligibility enum plus a note; `deadline_tz` required.
3. `/admin/opportunities` (+ `/new`, `/[id]`): the campus is fixed to the grant (DS-2), and the target is the own campus only. `/hq/opportunities`: a target picker (one, several, or `targets_all`). Draft, publish, archive and delete. Creator and updater shown. Audits `opportunity.*`.
Tests: the validation cases; AC-OPP-02 (a campus admin cannot create for, read the drafts of, or edit another campus, including body tampering with targets); AC-OPP-03 (HQ targets two campuses and then all, with correct visibility); AUTHZ.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 18.3 until AC-OPP-02 and AC-OPP-03 pass.
```

#### Prompt 18.3: Student opportunities portal

```text
[Phase 18 · Prompt 18.3] Student opportunities portal (/app/opportunities) — tabs, cards, filters, search, bookmarks
Follow prompts.md §0.
Precheck (G1): 18.2 deliverables pass.
Read: plan.md §11.6 (student UI, filters, matches my profile), §5.3 (routes), §15.2.
Implement:
1. DAL: published opportunities visible to the viewer's campus (target rows or `targets_all`), with filters and keyword search (tsvector plus trigram), paginated.
2. `/app/opportunities` and `/app/opportunities/[category]`:
   • tabs Hackathons, Fellowships, Internships, Jobs, Other;
   • cards: title, organiser, a deadline countdown chip, compensation formatting ("₹15k–25k / month", "Unpaid", "Not stated"), mode and location, a one-line eligibility summary, skills chips;
   • filters: category, year, deadline range, closing soon, age (typed; NEVER stored or sent to analytics), gender eligibility, paid or unpaid, compensation range, location, mode, skills, degree and branch, experience level, organiser, keyword;
   • defaults: open and upcoming, sorted by deadline ascending.
3. `/app/opportunities/item/[id]`: every field, attribution ("Added by <campus> team" or "Mirai HQ"), last checked, and Apply (SafeExternalLink). Bookmark toggle. `/app/opportunities/saved`.
4. A "Matches my profile" toggle that uses ONLY campus, year, degree and branch from the roster (AC-OPP-06).
Tests: AC-OPP-01 (each filter narrows correctly on fixture data); AC-OPP-05 (anonymous → redirect or 401, no data); AC-OPP-06 (the query never references gender or age); E2E at 390 px; AUTHZ (an item targeted to another campus → 404 for the student).
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 18.4 until AC-OPP-01, AC-OPP-05 and AC-OPP-06 pass.
```

#### Prompt 18.4: Lifecycle job and exports

```text
[Phase 18 · Prompt 18.4] Opportunity lifecycle job, auto-archive, exports
Follow prompts.md §0.
Precheck (G1): 18.3 deliverables pass.
Read: plan.md §11.6 (lifecycle), §8.3 (`opportunity.lifecycle`), §20 (closing-soon and auto-archive settings).
Implement:
1. The settings `opportunities.closingSoonDays` (7) and `opportunities.autoArchiveDays` (14).
2. Job `opportunity.lifecycle` (hourly, singleton): compute the derived status (upcoming, open, closing soon, closed); auto-archive N days after the deadline (audited as `system`); flag listings without a deadline for review after 60 days (an admin-visible badge).
3. Register ListDefinition `opportunities` (admin and HQ; CSV).
Tests: lifecycle transitions at the boundary times (in the IST time zone); AC-OPP-04 archive part; export counts and scope.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 18.5 until the lifecycle boundary tests pass.
```

#### Prompt 18.5: Final audit, repair and handoff

```text
[Phase 18 · Prompt 18.5 — FINAL AUDIT, REPAIR & HANDOFF] Opportunities (manual)
Follow prompts.md §0. This is the mandatory audit: verify and repair.
A1 Re-read Phase 18 (P18-AC-1…5), prompts.md §3 D-4 and §13, and plan.md §11.6.
A2 Inspect the full diff.
A3 Verify Prompts 18.2–18.4 with evidence.
A4 Run DB-CHECKS, CHECKS, E2E and AUTHZ, and run the lifecycle job.
A5 Trace: a campus admin posts an internship → a student of that campus filters, opens and bookmarks it, then applies through an external link → the deadline passes → closed → auto-archived; HQ publishes to all campuses.
A6 Denied: a campus admin acting on another campus's listing; a student opening a listing not targeted to their campus; anonymous access; a student exporting.
A7 Scan: no ingestion, scraping or source adapters (`rg -n "adzuna|devpost|greenhouse|lever|rss" apps packages` must return only docs); the age value is not persisted; no TODOs.
A8 Fix and re-run.
A9 Confirm the §13 deferred items are untouched.
A10 No secrets.
A11 Update IMPLEMENTATION_STATUS.md (Phase 18). OQ-07 stays open for §13.
A12 Update PHASE_HANDOFF.md.
A13 Only intended changes. No commits.
Gate: PASS only if P18-AC-1…5 are all met.
If PASS, end with exactly: "PHASE 18 PASSED — you may start Phase 19 in a new Claude Code chat using its Phase Kickoff prompt."
```

---

### Phase 19: Events, clubs, public events page and landing cards

| | |
|---|---|
| **Purpose** | Campus events and clubs for members, a strictly public events page, and HQ-managed landing cards. |
| **Prerequisites** | Phase 18 PASS. |
| **Scope** | plan.md §11.16 (events, clubs), §9.7 (`event`, `club`, `club_membership`), §5.2 (`/events`), §3.2 CR-16, §11.12 (landing cards); CA-04 (events and clubs part), HQ-05 (home cards); AC-PUB-09 (events part); OQ-28 (speaker consent for public events). |
| **Out of scope** | The practice promo carousel and the "What's new" feed (§12). Blogs (OQ-19). |
| **Size** | S–M |

**Acceptance criteria:**

| ID | Criterion |
|---|---|
| P19-AC-1 | The schema follows plan.md §9.7 for `event`, `club` and `club_membership`, plus `event.speaker_name` and `event.speaker_consent` (OQ-28) and a `landing_card` table (title, description, link, `image_url` as a URL only, order, active). |
| P19-AC-2 | Events: campus admins have CRUD for their own campus; HQ manages global events (campus NULL). Visibility is members or public. Members see their own campus's events plus global ones at `/app/events`. Audited. |
| P19-AC-3 | `/events` and `/events/[slug]` are public and list **only** `visibility = public` events: date and time (IST plus local), description, external registration link, and the speaker name only when consent is given. No student data. AC-PUB-09 (events part) passes. |
| P19-AC-4 | Clubs: campus-scoped CRUD; join and leave; `/app/clubs` and `/app/clubs/[slug]` list the lead and members to members only. |
| P19-AC-5 | Landing cards: HQ CRUD at `/hq/settings/landing`, rendered on `/`. Links are internal paths or https URLs. |
| P19-AC-6 | CHECKS, DB-CHECKS, E2E and AUTHZ pass. |

#### Prompt 19.1: Kickoff

```text
[Phase 19 · Prompt 19.1 — KICKOFF] Events, clubs, public events page and landing cards
Follow prompts.md §0. Fresh chat. No code edits in this prompt.
1. Read: prompts.md §0, §3 D-3 and the Phase 19 section; IMPLEMENTATION_STATUS.md; PHASE_HANDOFF.md; plan.md §3.2 CR-10, CR-16; §5.2 (`/events` row); §9.7 (event, club, club_membership); §11.12 (landing cards); §11.16; §20 OQ-28.
2. Run `git status` and compare with the handoff.
3. Verify Phase 18 PASS by re-running all checks.
4. Restate the scope, P19-AC-1…6, out-of-scope items (the practice carousel, blogs), and the files likely to change.
Completion gate: proceed only if Phase 18 is verified PASS.
```

#### Prompt 19.2: Events and the public events page

```text
[Phase 19 · Prompt 19.2] Events (campus/global CRUD, member view) and public /events
Follow prompts.md §0.
Precheck (G1): 19.1 READY.
Read: plan.md §9.7 (event), §11.16, §5.2 (`/events`), §3.2 CR-16.
Implement:
1. A migration for `event` per plan.md §9.7, plus `slug` (unique), `speaker_name` (nullable) and `speaker_consent` (boolean, default false); `poster_url` is a URL only.
2. Admin CRUD: `/admin/events` (own campus) and `/hq/events` (global or any campus). Validation: https registration URL; `ends_at ≥ starts_at`. Audits `event.*`.
3. `/app/events`: own campus plus global events, upcoming first.
4. Public `/events` and `/events/[slug]` (PublicShell; indexable): ONLY `visibility='public'`, through a public projector (title, description, times, registration link, poster URL, and the speaker name only when `speaker_consent` is true). No `campus_id` internals and no student data. Add these routes to the sitemap and the public route list.
5. A ListDefinition `events` (CSV, admin and HQ).
Tests: AC-PUB-09 (events part): a members-only event never appears publicly, by URL or listing; the speaker is hidden without consent; AUTHZ (a campus admin acting on another campus's event → 404); E2E for anonymous `/events`.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 19.3 until no members-only event is reachable anonymously (tests).
```

#### Prompt 19.3: Clubs and landing cards

```text
[Phase 19 · Prompt 19.3] Clubs (CRUD, membership) and HQ landing cards
Follow prompts.md §0.
Precheck (G1): 19.2 deliverables pass.
Read: plan.md §9.7 (club, club_membership), §11.16 (clubs), §11.12 (landing cards), §2.4 (legacy club names, as DEMO seed only).
Implement:
1. Migrations for `club` (`UNIQUE(campus_id, slug)`), `club_membership` and `landing_card`.
2. Clubs: `/admin/clubs` (own campus CRUD) and `/hq/clubs`; `/app/clubs` and `/app/clubs/[slug]` (join and leave; the member list is visible to members of the same campus only). `seed:dev` adds the DEMO clubs (Kaizen Tech, Nexcell, Khel Society, Malhar), labelled DEMO.
3. Landing cards: `/hq/settings/landing` CRUD (order, active, link as an internal path or https, `image_url` as https only). The `/` page renders the active cards. Audit `settings.update`.
Tests: a club member list is not visible to other campuses or anonymous users; join and leave; landing-card link validation; AUTHZ; E2E.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 19.4 until the club visibility and landing-card tests pass.
```

#### Prompt 19.4: Final audit, repair and handoff

```text
[Phase 19 · Prompt 19.4 — FINAL AUDIT, REPAIR & HANDOFF] Events, clubs, public events, landing cards
Follow prompts.md §0. This is the mandatory audit: verify and repair.
A1 Re-read Phase 19 (P19-AC-1…6) and plan.md §11.16, CR-16.
A2 Inspect the full diff.
A3 Verify Prompts 19.2–19.3 with evidence.
A4 Run DB-CHECKS, CHECKS, E2E and AUTHZ.
A5 Trace: HQ creates a public webinar with consent → it appears on `/events`; a campus admin creates a members-only event → visible only in `/app/events` for that campus; a student joins a club; HQ edits the landing cards.
A6 Denied: anonymous access to members-only events and club member lists; cross-campus CRUD; a student editing an event.
A7 Scan: no promo-carousel or practice widgets; the public pages contain no student data; no TODOs.
A8 Fix and re-run.
A9 Confirm the §12 items are untouched.
A10 No secrets.
A11 Update IMPLEMENTATION_STATUS.md (Phase 19). Note OQ-28.
A12 Update PHASE_HANDOFF.md.
A13 Only intended changes. No commits.
Gate: PASS only if P19-AC-1…6 are all met.
If PASS, end with exactly: "PHASE 19 PASSED — you may start Phase 20 in a new Claude Code chat using its Phase Kickoff prompt."
```

---

### Phase 20: Student directory and profile view

| | |
|---|---|
| **Purpose** | Verified students browse each other's permitted profiles. HQ controls field visibility. |
| **Prerequisites** | Phase 19 PASS. |
| **Scope** | plan.md §11.3, §4.5, §5.1 (intercepting modal), §5.3 (`/app/students`); PROF-06, PRIV-02, PRIV-05, DS-3, DS-4; AC-PROF-04, AC-PROF-05; OQ-04 and OQ-12 (default: cross-campus allowed). |
| **Out of scope** | — |
| **Size** | M |

**Acceptance criteria:**

| ID | Criterion |
|---|---|
| P20-AC-1 | HQ privacy editor at `/hq/settings/privacy`: per-field audience within the registry's hard maximum. It can never widen past the maximum and never reach anonymous. `requireFreshAuth`; audited. Projectors read the effective audience. Student opt-ins are respected. |
| P20-AC-2 | `/app/students` directory: trigram search on name and skill; filters (campus when cross-campus is allowed, batch, track, skills, linked platforms); cards; 24 per page; active students only. |
| P20-AC-3 | `student_profile.profile_slug` (unique, generated, never the roll number). `/app/students/[slug]` page plus an intercepting `(.)students/[slug]` modal, both going through the same authorization. The leaderboard rows from Phase 14 open the modal. |
| P20-AC-4 | Profile sections follow plan.md §11.3, verified-only. Resume appears only with the opt-in. Email, phone, roll number, academics, readiness, pending items and notes are never included (AC-PROF-04). Anonymous visitors are blocked (AC-PROF-05). |
| P20-AC-5 | CHECKS, DB-CHECKS, E2E and AUTHZ pass. |

#### Prompt 20.1: Kickoff

```text
[Phase 20 · Prompt 20.1 — KICKOFF] Student directory and profile view
Follow prompts.md §0. Fresh chat. No code edits in this prompt.
1. Read: prompts.md §0 and the Phase 20 section; IMPLEMENTATION_STATUS.md; PHASE_HANDOFF.md; plan.md §3.2 CR-11; §4.5 (the whole table); §4.6 DS-3, DS-4; §5.1 (intercepting route); §11.3; §17.2 (AC-PROF-04, 05); the Next 16 docs for intercepting and parallel routes.
2. Run `git status` and compare with the handoff.
3. Verify Phase 19 PASS by re-running all checks.
4. Record OQ-04 and OQ-12: the default `directory.crossCampus = true` is kept from Phase 7.
5. Restate the scope, P20-AC-1…5 and the files likely to change.
Completion gate: proceed only if Phase 19 is verified PASS.
```

#### Prompt 20.2: HQ privacy editor and projector coverage

```text
[Phase 20 · Prompt 20.2] HQ field-visibility editor and projector coverage audit
Follow prompts.md §0.
Precheck (G1): 20.1 READY.
Read: plan.md §4.5, §10.4 (field registry row), §11.12 (privacy settings).
Implement:
1. `/hq/settings/privacy`: a table of every registered field (entity, key, the current audience, the hard maximum, sensitive). The editor only offers audiences ≤ the maximum, never `anonymous`. `requireFreshAuth`. Audit `settings.update`. Values are stored in `system_setting` (`privacy.fieldAudience`).
2. `project()` uses the effective audience: min(HQ setting, registry maximum), adjusted by the student's opt-ins where the registry allows them.
3. A coverage test: every column of every entity exposed through a DTO is registered (a test fails on unregistered keys), and no field's maximum includes anonymous except the public campus and public event fields.
Tests: narrowing a field hides it from members immediately; an attempt to widen past the maximum is rejected by the server; the coverage test; AUTHZ.
Run: CHECKS, DB-CHECKS, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 20.3 until the coverage test passes and widening is impossible.
```

#### Prompt 20.3: Directory

```text
[Phase 20 · Prompt 20.3] Directory (/app/students) and profile slugs
Follow prompts.md §0.
Precheck (G1): 20.2 deliverables pass.
Read: plan.md §11.3 (directory bullet), §4.6 DS-3/DS-4.
Implement:
1. A migration adding `student_profile.profile_slug` (unique; generated as `firstname-lastname-<4 chars>`; regenerable by the student once; never derived from the roll number or email). Backfill existing rows.
2. DAL `listDirectory(scope, query)`: the student's own campus, or all campuses when `directory.crossCampus`; active students only; trigram search on name and skills; filters for batch, track, skills and linked platforms; projected for the `members` audience.
3. `/app/students`: cards (name, campus · batch, track, top skills, platform chips), filters (FilterDrawer on mobile), 24 per page, empty and error states.
Tests: scope with cross-campus on and off; deactivated students excluded; DTO `forbiddenKeys`; E2E at 390 px.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 20.4 until the scope and forbidden-key tests pass.
```

#### Prompt 20.4: Profile page and modal

```text
[Phase 20 · Prompt 20.4] Profile page + intercepting modal; leaderboard integration
Follow prompts.md §0.
Precheck (G1): 20.3 deliverables pass.
Read: plan.md §11.3 (profile view sections and "never shown"), §5.1, §12.6 (data states).
Implement:
1. `/app/students/[slug]` (full page) and an intercepting `(.)students/[slug]` modal (Next 16 conventions). Both call the same DAL and projector.
2. Sections:
   • header (name, campus · year/batch · track, external buttons via SafeExternalLink for GitHub, LinkedIn, LeetCode, Codeforces, CodeChef, GFG, HackerRank and portfolio, plus the resume only when shared);
   • About;
   • Competitive programming cards with DataStateBadge;
   • Open Source summary with a link to `/app/open-source/[handle]`;
   • verified projects (live URL, optional repo, tags, team note);
   • verified achievements, hackathons and certificates with proof links.
3. Replace the Phase 14 leaderboard drawer and the Phase 12 leaderboard row action with the modal.
4. The own profile through this route shows the members view, with a hint linking to Edit Profile.
Tests: AC-PROF-04 (the payload lacks email, phone, roll number, academics, readiness, pending items and notes, checked through AUTHZ `forbiddenKeys`); AC-PROF-05 (anonymous → redirect, no payload); a pending project is never shown; E2E: open from the directory, from a leaderboard, and by direct URL; modal keyboard focus.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 20.5 until AC-PROF-04 and AC-PROF-05 pass.
```

#### Prompt 20.5: Final audit, repair and handoff

```text
[Phase 20 · Prompt 20.5 — FINAL AUDIT, REPAIR & HANDOFF] Student directory and profile view
Follow prompts.md §0. This is the mandatory audit: verify and repair.
A1 Re-read Phase 20 (P20-AC-1…5) and plan.md §4.5, §11.3.
A2 Inspect the full diff.
A3 Verify Prompts 20.2–20.4 with evidence.
A4 Run DB-CHECKS, CHECKS, E2E and AUTHZ.
A5 Trace: a student searches the directory → opens a profile modal → follows the GitHub link; HQ narrows "skills" to self-only → it disappears for members; a student shares their resume → it becomes visible to members.
A6 Denied: anonymous access to a profile; cross-campus browsing with the toggle off; a widening attempt; hidden fields in any payload.
A7 Scan: dead links (the leaderboard drawer is fully replaced); no TODOs; empty states.
A8 Fix and re-run.
A9 Confirm no later-phase work was added.
A10 No secrets.
A11 Update IMPLEMENTATION_STATUS.md (Phase 20). Note OQ-04 and OQ-12.
A12 Update PHASE_HANDOFF.md.
A13 Only intended changes. No commits.
Gate: PASS only if P20-AC-1…5 are all met.
If PASS, end with exactly: "PHASE 20 PASSED — you may start Phase 21 in a new Claude Code chat using its Phase Kickoff prompt."
```

---

### Phase 21: Campus Admin overview, follow-up, team and activity

| | |
|---|---|
| **Purpose** | The campus dashboard and operational views, plus the audit viewers. |
| **Prerequisites** | Phase 20 PASS. |
| **Scope** | plan.md §11.11 (overview, team), §14.3 (viewing), §5.4 (`/admin`, `/admin/team`, `/admin/activity`), §5.5 (`/hq/audit`); CA-01, CA-05, SEC-04 (viewers). |
| **Out of scope** | Cross-campus comparisons (Phase 22), PDF (Phase 23). |
| **Size** | M |

**Acceptance criteria:**

| ID | Criterion |
|---|---|
| P21-AC-1 | The `/admin` overview has every panel in the plan.md §11.11 table, using scoped aggregate queries. Each tile links to a filtered list. It replaces the minimal admin home. |
| P21-AC-2 | A follow-up list with reason codes: incomplete profile, no coding handle, no activity for 30 days, missing tests by type, stale or failed sync, and backlog or attendance flags only for titles allowed to see them. A ListDefinition `followup`. |
| P21-AC-3 | `/admin/team` is read-only: titles, last login, last activity. |
| P21-AC-4 | `/admin/activity` shows the campus audit feed (before and after values for non-sensitive fields). `/hq/audit` covers all campuses, with filters and a ListDefinition `audit`. Academic diffs are visible to the Super Admin only. |
| P21-AC-5 | CHECKS, DB-CHECKS, E2E and AUTHZ pass. |

#### Prompt 21.1: Kickoff

```text
[Phase 21 · Prompt 21.1 — KICKOFF] Campus Admin overview, follow-up, team and activity
Follow prompts.md §0. Fresh chat. No code edits in this prompt.
1. Read: prompts.md §0 and the Phase 21 section; IMPLEMENTATION_STATUS.md; PHASE_HANDOFF.md; plan.md §11.11 (the overview table, team), §14.3, §4.5 (title tiers), §5.4, §5.5 (`/hq/audit`).
2. Run `git status` and compare with the handoff.
3. Verify Phase 20 PASS by re-running all checks.
4. Restate the scope, P21-AC-1…5 and the files likely to change.
Completion gate: proceed only if Phase 20 is verified PASS.
```

#### Prompt 21.2: Campus overview metrics

```text
[Phase 21 · Prompt 21.2] /admin overview panels with scoped aggregates
Follow prompts.md §0.
Precheck (G1): 21.1 READY.
Read: plan.md §11.11 (the overview table: Students, Profile completion, Readiness, Coding participation, Open source, Verification, Opportunities and events, Follow-up count, Activity).
Implement:
1. DAL aggregate functions (one scoped SQL query each; no fetch-all) for every panel.
2. `/admin` overview (replacing the minimal home): StatTiles and charts (Recharts) with text equivalents. Each tile links to the matching filtered list (students, verification, rankings, opportunities and so on).
3. HQ visiting with a campus selected sees the same overview for that campus (read-only link from `/hq`).
Tests: each aggregate is checked against fixture expectations; scope (another campus's data never counted); E2E with every link resolving; AUTHZ.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 21.3 until the aggregate correctness and scope tests pass.
```

#### Prompt 21.3: Follow-up list, team page and audit viewers

```text
[Phase 21 · Prompt 21.3] Follow-up list, /admin/team, /admin/activity, /hq/audit
Follow prompts.md §0.
Precheck (G1): 21.2 deliverables pass.
Read: plan.md §11.11 (follow-up list, team), §14.3 (viewing and integrity), §4.5.
Implement:
1. A follow-up list (`/admin` section plus a full page): one row per student with reason codes and next-step text. Backlog and attendance reasons appear only for audiences allowed to see the academic summary. ListDefinition `followup` (CSV).
2. `/admin/team`: active campus-admin grants (title, name, last login, last activity), read-only.
3. `/admin/activity`: a campus-scoped audit feed (actor, action, entity, time, and before and after values for non-sensitive fields only, with academic diffs redacted). `/hq/audit`: everything, with filters for actor, action, entity, date and campus, and ListDefinition `audit`.
Tests: the follow-up reasons on fixtures; title tiering for the academic reasons; audit redaction for campus admins; AUTHZ.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 21.4 until the tiering and redaction tests pass.
```

#### Prompt 21.4: Final audit, repair and handoff

```text
[Phase 21 · Prompt 21.4 — FINAL AUDIT, REPAIR & HANDOFF] Campus Admin overview, follow-up, team and activity
Follow prompts.md §0. This is the mandatory audit: verify and repair.
A1 Re-read Phase 21 (P21-AC-1…5) and plan.md §11.11, §14.3.
A2 Inspect the full diff.
A3 Verify Prompts 21.2–21.3 with evidence.
A4 Run DB-CHECKS, CHECKS, E2E and AUTHZ.
A5 Trace: a campus admin opens `/admin` → clicks the verification backlog → reviews; opens the follow-up list → exports it; checks the team and activity pages.
A6 Denied: another campus's data in any aggregate; academic reasons for a President; a campus admin opening `/hq/audit`.
A7 Scan: hard-coded numbers (L10 legacy pattern) — none; colour-only charts; no TODOs.
A8 Fix and re-run.
A9 Confirm no cross-campus comparison or PDF work was added.
A10 No secrets.
A11 Update IMPLEMENTATION_STATUS.md (Phase 21).
A12 Update PHASE_HANDOFF.md.
A13 Only intended changes. No commits.
Gate: PASS only if P21-AC-1…5 are all met.
If PASS, end with exactly: "PHASE 21 PASSED — you may start Phase 22 in a new Claude Code chat using its Phase Kickoff prompt."
```

---

### Phase 22: HQ overview, cross-campus comparison and reports

| | |
|---|---|
| **Purpose** | HQ's cross-campus overview and the full report set. |
| **Prerequisites** | Phase 21 PASS. |
| **Scope** | plan.md §11.12 (overview), §11.13 (reports 1–9), §5.5 (`/hq`, `/hq/reports`); HQ-01, RPT-01; AC-ROLE-06 (comparison part). |
| **Out of scope** | PDF (Phase 23). |
| **Size** | M |

**Acceptance criteria:**

| ID | Criterion |
|---|---|
| P22-AC-1 | `/hq` overview: a campus selector plus filters (session, year, batch, section, category, platform, date range); the comparison table with every column in plan.md §11.12; charts (readiness distribution by campus, snapshot trends, platform adoption). Aggregates only. Academic aggregates are HQ-only. Drill-downs that include academic data are audited. |
| P22-AC-2 | Reports 1–9 from plan.md §11.13 under `/hq/reports/*` (all campuses) and `/admin/reports/*` (own campus). Each has filters, a chart, a table and a CSV export through ListDefinitions `reports.*`. |
| P22-AC-3 | CHECKS, DB-CHECKS, E2E and AUTHZ pass. |

#### Prompt 22.1: Kickoff

```text
[Phase 22 · Prompt 22.1 — KICKOFF] HQ overview, comparison and reports
Follow prompts.md §0. Fresh chat. No code edits in this prompt.
1. Read: prompts.md §0 and the Phase 22 section; IMPLEMENTATION_STATUS.md; PHASE_HANDOFF.md; plan.md §11.12 (overview), §11.13, §13.7 (snapshot comparisons), §4.3 (reports visibility).
2. Run `git status` and compare with the handoff.
3. Verify Phase 21 PASS by re-running all checks.
4. Restate the scope, P22-AC-1…3 and the files likely to change.
Completion gate: proceed only if Phase 21 is verified PASS.
```

#### Prompt 22.2: HQ overview and campus comparison

```text
[Phase 22 · Prompt 22.2] /hq overview and cross-campus comparison
Follow prompts.md §0.
Precheck (G1): 22.1 READY.
Read: plan.md §11.12 (overview bullets and comparison columns), §4.5 (academic aggregates).
Implement:
1. Aggregate DAL functions (Super Admin scope) producing one row per campus with every comparison column in plan.md §11.12, honouring the filters.
2. `/hq` overview (replacing the minimal home): the filter bar, the comparison table (sticky first column; horizontal scroll on mobile), and charts with text and table equivalents (readiness distribution by campus, snapshot trends from Phase 17, platform adoption).
3. Drill-down links to scoped lists. An audit entry when a drill-down exposes individual academic data.
Tests: aggregate correctness on fixtures; no individual personal data in comparison payloads; AC-ROLE-06 comparison part; AUTHZ (campus admins and students denied).
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 22.3 until the correctness and privacy tests pass.
```

#### Prompt 22.3: Reports 1–9

```text
[Phase 22 · Prompt 22.3] Reports 1–9 (HQ and campus-scoped) with CSV exports
Follow prompts.md §0.
Precheck (G1): 22.2 deliverables pass.
Read: plan.md §11.13 (the nine reports), §14.2.
Implement: for each report (1 campus comparison and verification throughput; 2 readiness by batch and year with a quarterly trend; 3 profile completion and platform adoption over time; 4 LeetCode, Codeforces and CodeChef participation and trends from `coding_metrics_history`; 5 open-source monthly opened, merged and closed counts, organisations and contributors; 6 verification status and age buckets; 7 opportunities by category, eligibility and deadline status, plus bookmarks; 8 assessment coverage and averages by subject; 9 students requiring action):
• a page under `/hq/reports/<key>` (all campuses) and `/admin/reports/<key>` (own campus);
• filters (ListQuery); a chart with a table equivalent; a ListDefinition `reports.<key>` (CSV).
Tests: each report's figures checked against fixture expectations; scope; export counts; AUTHZ.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 22.4 until all nine reports pass the correctness and scope tests.
```

#### Prompt 22.4: Final audit, repair and handoff

```text
[Phase 22 · Prompt 22.4 — FINAL AUDIT, REPAIR & HANDOFF] HQ overview, comparison and reports
Follow prompts.md §0. This is the mandatory audit: verify and repair.
A1 Re-read Phase 22 (P22-AC-1…3) and plan.md §11.12, §11.13.
A2 Inspect the full diff.
A3 Verify Prompts 22.2–22.3 with evidence.
A4 Run DB-CHECKS, CHECKS, E2E and AUTHZ.
A5 Trace: HQ compares campuses → drills into one → opens report 9 → exports it; a campus admin opens their campus version of report 2.
A6 Denied: campus admins on `/hq/*`; cross-campus report data for a campus admin; students on any report.
A7 Scan: aggregates leaking individual emails or academic values; no TODOs; empty-data states for new campuses.
A8 Fix and re-run.
A9 Confirm no PDF work was added.
A10 No secrets.
A11 Update IMPLEMENTATION_STATUS.md (Phase 22).
A12 Update PHASE_HANDOFF.md: the full ListDefinition inventory for Phase 23.
A13 Only intended changes. No commits.
Gate: PASS only if P22-AC-1…3 are all met.
If PASS, end with exactly: "PHASE 22 PASSED — you may start Phase 23 in a new Claude Code chat using its Phase Kickoff prompt."
```

---

### Phase 23: PDF exports and export completion

| | |
|---|---|
| **Purpose** | Every filterable admin and HQ list exports to CSV **and** PDF, safely, with students able to export their own data. |
| **Prerequisites** | Phase 22 PASS. |
| **Scope** | plan.md §14.2 (PDF, scope, audit), §9.11 (`export_job`), §5.6 (export endpoints), §10.4 (own-data export); EXP-01, EXP-02; AC-EXP-04. |
| **Out of scope** | — |
| **Size** | M |

**Acceptance criteria:**

| ID | Criterion |
|---|---|
| P23-AC-1 | `export_job`, and PDF generation with `@react-pdf/renderer` in the worker: A4, landscape when there are more than 7 columns; a header (title, scope, human-readable filters, generated-at in IST, generated-by); a footer (page n of N, confidentiality line); a repeated table header; column selection. Up to 2,000 rows is handled promptly; larger exports are queued with a notification. Downloads at `/api/v1/exports/download/[id]` are for the requester only, for 24 h, then purged. AC-EXP-04 passes. |
| P23-AC-2 | A coverage test proves that every admin and HQ list page offers both CSV and PDF through its registered ListDefinition. |
| P23-AC-3 | `requireFreshAuth` applies to exports with sensitive columns (academic, contact). Every export is audited. Students have an own-data export (JSON plus CSV) in `/app/me/settings`. |
| P23-AC-4 | CHECKS, DB-CHECKS, E2E and AUTHZ pass. |

#### Prompt 23.1: Kickoff

```text
[Phase 23 · Prompt 23.1 — KICKOFF] PDF exports and export completion
Follow prompts.md §0. Fresh chat. No code edits in this prompt.
1. Read: prompts.md §0 and the Phase 23 section; IMPLEMENTATION_STATUS.md; PHASE_HANDOFF.md (the ListDefinition inventory); plan.md §5.6, §9.11 (`export_job`), §10.4 (data subject rights), §14.2, §17.2 (AC-EXP-01…04).
2. Run `git status` and compare with the handoff.
3. Verify Phase 22 PASS by re-running all checks.
4. Restate the scope, P23-AC-1…4 and the files likely to change.
Completion gate: proceed only if Phase 22 is verified PASS.
```

#### Prompt 23.2: PDF pipeline

```text
[Phase 23 · Prompt 23.2] PDF export pipeline (export_job, worker rendering, download, TTL)
Follow prompts.md §0.
Precheck (G1): 23.1 READY.
Read: plan.md §14.2 (PDF bullets), §9.11 (`export_job`), §8.3 (`export.pdf`, `maintenance.purge`).
Implement:
1. A migration for `export_job` per plan.md §9.11 (PDF bytes in `bytea`; `expires_at`).
2. `POST /api/v1/exports/[list]/pdf` (`routeHandler`, same Scope and columns as CSV) → an `export_job` → the worker job `export.pdf` renders with `@react-pdf/renderer` (justify the dependency): the layout rules from P23-AC-1. Up to 2,000 rows: the client polls and downloads when ready (typically within seconds). Larger: queued, with an in-app notification on completion.
3. `GET /api/v1/exports/download/[id]`: requester only; 404 otherwise; refused after expiry.
4. Purge of expired export bytes (a `maintenance.purge` sub-task, or a dedicated job).
Tests: AC-EXP-04 (the header and footer contents, verified by parsing the PDF text); 237 filtered rows → 237 rows in the PDF; requester-only download; expiry; AUTHZ.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 23.3 until AC-EXP-04 and the requester-only and expiry tests pass.
```

#### Prompt 23.3: Export coverage, re-auth and own-data export

```text
[Phase 23 · Prompt 23.3] Export coverage across all lists, sensitive-export re-auth, student own-data export
Follow prompts.md §0.
Precheck (G1): 23.2 deliverables pass.
Read: plan.md §14.2 (scope, audit, re-auth), §10.4 (data subject rights).
Implement:
1. Add the PDF action to every registered ListDefinition and every list page's export menu (CSV and PDF).
2. A coverage test: enumerate the admin and HQ list routes from the route manifest and assert that each has a registered ListDefinition with both formats.
3. Columns flagged `sensitive` (academic, contact) → `requireFreshAuth(15)` before export; `contains_sensitive: true` recorded in the audit.
4. Students: "Download my data" on `/app/me/settings` (JSON plus CSV of their own profile, links, work items, metrics, readiness and their own academic record). Audited. Rate-limited to 3 per day.
Tests: the coverage test; the re-auth gate; the own-data export contains only the student's own data; AUTHZ (students cannot export lists).
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 23.4 until the coverage test passes for every list.
```

#### Prompt 23.4: Final audit, repair and handoff

```text
[Phase 23 · Prompt 23.4 — FINAL AUDIT, REPAIR & HANDOFF] PDF exports and export completion
Follow prompts.md §0. This is the mandatory audit: verify and repair.
A1 Re-read Phase 23 (P23-AC-1…4) and plan.md §14.2.
A2 Inspect the full diff.
A3 Verify Prompts 23.2–23.3 with evidence.
A4 Run DB-CHECKS, CHECKS, E2E and AUTHZ, with the worker running.
A5 Trace: a campus admin exports a filtered list to CSV and PDF; HQ exports an academic list (re-auth prompt); a student downloads their own data.
A6 Denied: another user's export download; a campus admin exporting another campus; a student exporting lists; an expired download.
A7 Scan: PDF pages unreadable at 9–10 pt; missing filter context; no TODOs.
A8 Fix and re-run.
A9 Confirm no unrelated features were added.
A10 No secrets. Export files are not written to disk.
A11 Update IMPLEMENTATION_STATUS.md (Phase 23).
A12 Update PHASE_HANDOFF.md.
A13 Only intended changes. No commits.
Gate: PASS only if P23-AC-1…4 are all met.
If PASS, end with exactly: "PHASE 23 PASSED — you may start Phase 24 in a new Claude Code chat using its Phase Kickoff prompt."
```

---

### Phase 24: Security, privacy, performance and accessibility hardening

| | |
|---|---|
| **Purpose** | System-wide verification and hardening before release. No new features. |
| **Prerequisites** | Phase 23 PASS. |
| **Scope** | plan.md §10 (all), §10.6 (retention), §14.3 (integrity), §17.1 (security, performance, accessibility layers), §18.1, §19, §21.1; SEC-01…04, PRIV-01…07, UX-01; AC-OPS-02, AC-UX-01; the RLS decision; OQ-24 and OQ-23 (recorded). |
| **Out of scope** | New features. Deployment. |
| **Size** | L |

**Acceptance criteria:**

| ID | Criterion |
|---|---|
| P24-AC-1 | Security: AUTHZ covers 100% of registered actions and routes, with a coverage report. An IDOR suite runs tamper helpers over every ID-bearing route. An anonymous crawler of the public routes and sitemap finds no DEMO student names or emails. The CSP has no `unsafe-inline` for scripts. `pnpm audit` has no unresolved high or critical issues (each exception documented). Headers, rate limits and CSRF origin checks are verified. XSS payload tests run on every free-text field. |
| P24-AC-2 | Privacy: payload allowlist checks run for every read endpoint and audience. Logs contain no personal data or secrets (a log scan). ADR-0007 records the RLS decision (adopt, implemented and tested; or defer, with rationale recorded in §15). |
| P24-AC-3 | Retention: the `maintenance.purge` job (expired tokens and sessions, import rows older than 30 days, export bytes older than 24 h, deactivated students' contact fields after the configured period from plan.md §10.6) is tested. AC-OPS-02: a test iterates every action marked audited and asserts that an audit row is written. Audit append-only is re-verified. The optional hash chain is either implemented or deferred in an ADR. |
| P24-AC-4 | Performance: k6 scripts and results (leaderboard p95 < 300 ms server time at 50 rps; directory search; a 10,000-row CSV in under 10 s). Index tuning with `EXPLAIN` evidence. Slow-query logging at 200 ms. |
| P24-AC-5 | Accessibility and responsive: axe runs on every page template (generated from the route manifest) with no serious or critical issues. A manual keyboard checklist for the key flows. Screenshots at 390, 768, 1024 and 1440 px for the key screens. AC-UX-01 passes. |
| P24-AC-6 | CHECKS, DB-CHECKS, E2E and AUTHZ pass. |

#### Prompt 24.1: Kickoff

```text
[Phase 24 · Prompt 24.1 — KICKOFF] Security, privacy, performance and accessibility hardening
Follow prompts.md §0. Fresh chat. No code edits in this prompt.
1. Read: prompts.md §0 and the Phase 24 section; IMPLEMENTATION_STATUS.md (every phase entry, especially known defects); PHASE_HANDOFF.md; plan.md §10 (all), §14.3, §17.1, §18.1, §19, §21.1.
2. Run `git status` and compare with the handoff.
3. Verify Phase 23 PASS by re-running all checks.
4. Collect the known defects and technical debt from the status file into a hardening backlog. Record OQ-23 and OQ-24.
5. Restate the scope, P24-AC-1…6 and the files likely to change (tests, configs, small fixes only).
Completion gate: proceed only if Phase 23 is verified PASS.
```

#### Prompt 24.2: Security and privacy hardening

```text
[Phase 24 · Prompt 24.2] Security and privacy hardening (AUTHZ coverage, IDOR suite, crawler, CSP, deps, XSS)
Follow prompts.md §0.
Precheck (G1): 24.1 READY.
Read: plan.md §10.2–§10.5, §17.1 (security row), §21.2 (security and privacy checklist).
Implement:
1. An AUTHZ coverage report: registered actions and routes against matrix rows. It must be 100%, so add any missing rows.
2. An IDOR suite: for every route or action taking an ID, run the `tamper()` helpers (path, query, body) across the fixtures. Expect 404 or 403 and an audited `authz.denied`.
3. An anonymous crawler test: crawl `/`, the sitemap and every public route. Assert that no DEMO student name, email or roll number appears and that private routes redirect.
4. A CSP review (nonces; no `unsafe-inline` scripts); a header check; the rate limits re-verified; CSRF Origin checks for route handlers.
5. XSS: inject payloads into every free-text field (bio, project descriptions, opportunity descriptions, event descriptions, review reasons) and assert that the rendered output is escaped or sanitised.
6. `pnpm audit`: fix, or document each exception with a justification.
7. A payload allowlist check for every read endpoint and audience, plus a log scan (run the suites with log capture and assert no emails, tokens or passwords).
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format, with the coverage numbers.
Completion gate: do not continue to 24.3 until AUTHZ coverage is 100% and the IDOR and crawler suites pass.
```

#### Prompt 24.3: Retention, audit integrity and the RLS decision

```text
[Phase 24 · Prompt 24.3] Retention/purge jobs, audit completeness and integrity, RLS decision
Follow prompts.md §0.
Precheck (G1): 24.2 deliverables pass.
Read: plan.md §10.6, §14.3 (actions list and integrity), §10.2 (defence in depth), §19.1 R4.
Implement:
1. `maintenance.purge` (daily): expired activation, reset and invite tokens and sessions; `import_job_row` older than 30 days; export bytes older than 24 h; contact fields of deactivated students after the configurable `retention.deactivatedContactYears` (default 2, pending OQ-24). Every purge class has a test.
2. AC-OPS-02: a test that iterates every action flagged `audited` and asserts that one audit row is written with the expected fields. Fix any gaps.
3. Re-verify that `audit_log` UPDATE and DELETE are denied to the runtime role.
4. Decide on the optional daily hash chain: implement it with a verification command, or record the deferral in an ADR.
5. ADR-0007 on PostgreSQL RLS: evaluate it for the campus-scoped tables (connection pooling, `SET LOCAL`, test impact). Either implement it with tests, or defer it with a rationale and add it to prompts.md §15.
Run: CHECKS, DB-CHECKS, E2E, AUTHZ.
Report in §0.4 format.
Completion gate: do not continue to 24.4 until AC-OPS-02 passes and ADR-0007 exists.
```

#### Prompt 24.4: Performance, accessibility and responsive QA

```text
[Phase 24 · Prompt 24.4] Performance (k6, indexes), accessibility (axe on every template), responsive QA
Follow prompts.md §0.
Precheck (G1): 24.3 deliverables pass.
Read: plan.md §17.1 (performance, accessibility, responsive rows), §18.1, §15.2, §15.3.
Implement:
1. k6 scripts (dev dependency or Docker image; justify the choice) for the leaderboard (target p95 < 300 ms server time at 50 rps on DEMO data at 1,000 students), directory search, and a 10,000-row CSV export (< 10 s). Record the actual results. Tune indexes using `EXPLAIN (ANALYZE)` evidence. Enable slow-query logging at 200 ms in dev and staging configs.
2. axe for every page template, generated from the route manifest and covering every role's zone, with no serious or critical violations. Fix the issues.
3. A manual keyboard checklist (documented in `docs/qa/keyboard.md`) for activation, onboarding, My Work, the verification queue, the marks grid, leaderboards and opportunity filters.
4. Responsive screenshots at 390, 768, 1024 and 1440 px for the key screens. Fix overflow and touch-target issues.
Run: CHECKS, E2E, AUTHZ, plus the k6 runs.
Report in §0.4 format, with the k6 numbers and the axe summary.
Completion gate: do not continue to 24.5 until the performance targets are met (or a documented, owner-accepted deviation exists) and axe is clean.
```

#### Prompt 24.5: Final audit, repair and handoff

```text
[Phase 24 · Prompt 24.5 — FINAL AUDIT, REPAIR & HANDOFF] Security, privacy, performance and accessibility hardening
Follow prompts.md §0. This is the mandatory audit: verify and repair.
A1 Re-read Phase 24 (P24-AC-1…6) and plan.md §10, §17.1, §21.1.
A2 Inspect the full diff (it should be tests, configs and fixes only).
A3 Verify Prompts 24.2–24.4 with evidence.
A4 Run DB-CHECKS, CHECKS, E2E and AUTHZ, the IDOR and crawler suites, and the k6 smoke run.
A5 Trace: the principal flow of every role, end to end, on a fresh DEMO dataset.
A6 Denied: the full IDOR suite plus anonymous access to every private route.
A7 Scan the whole repo for TODO/FIXME, mock data outside tests and seeds, dead links, non-functional controls, and missing states.
A8 Fix and re-run.
A9 Confirm no new features were added, and that the deferred §12 and §13 items are untouched.
A10 Run a secrets scan (`rg` for key patterns, or a secrets scanner if one is available) and confirm `.env` files are untracked.
A11 Update IMPLEMENTATION_STATUS.md (Phase 24), with the ADR-0007 decision and OQ-24.
A12 Update PHASE_HANDOFF.md, including the remaining production prerequisites.
A13 Only intended changes. No commits.
Gate: PASS only if P24-AC-1…6 are all met.
If PASS, end with exactly: "PHASE 24 PASSED — you may start Phase 25 in a new Claude Code chat using its Phase Kickoff prompt."
```

---

### Phase 25: Release readiness and final system acceptance

| | |
|---|---|
| **Purpose** | Production configuration, observability, CI/CD, backups, runbooks, legacy redirects, final legal text, and the final acceptance run. **No deployment without explicit owner approval.** |
| **Prerequisites** | Phase 24 PASS. **Owner inputs:** OQ-15 (hosting, region, budget), OQ-22 (email provider plus SPF, DKIM and DMARC), OQ-01 (production student and staff domains), OQ-24 (legal text and retention approval), `SENTRY_DSN`, OQ-14 (operations and backup owner), OQ-16 (legacy MongoDB data, if any). |
| **Scope** | plan.md §5.7, §8.4, §18, §21.2 (minus deferred items); REL-01; PUB-02 (final text); AC-OPS-01. |
| **Out of scope** | §12 and §13 deferred milestones. Production deploy unless the owner explicitly asks. |
| **Size** | M |

**Acceptance criteria:**

| ID | Criterion |
|---|---|
| P25-AC-1 | Production Dockerfiles for web and worker (multi-stage, non-root); production env validation (fails without the required production variables); Sentry wired (DSN from env; personal data scrubbed); structured logs; a documented `/api/ready`. |
| P25-AC-2 | The CI/CD pipeline builds the images and runs the checks. Migrations run as a separate, documented release step. Staging deploy and rollback procedures are documented. |
| P25-AC-3 | The legacy redirects from plan.md §5.7 are implemented and tested: every target exists, and `/blogs*` returns 410 by default per OQ-19. |
| P25-AC-4 | `/privacy`, `/terms`, `/help` and `/about` contain the owner-provided final text, with the draft banners removed. **If the text is not provided → BLOCKED.** |
| P25-AC-5 | Backups: PITR configuration documented for the chosen provider, a nightly logical dump script, and a restore runbook. A restore drill is executed against a local or staging target, with its timing recorded (AC-OPS-01). |
| P25-AC-6 | The runbooks from plan.md §18.5 are written. The final acceptance matrix (§11) is run with evidence. The launch checklist (plan.md §21.2, excluding deferred items) is evaluated item by item. |
| P25-AC-7 | CHECKS, DB-CHECKS, E2E and AUTHZ pass. Nothing is deployed without approval. |

#### Prompt 25.1: Kickoff and owner-input check

```text
[Phase 25 · Prompt 25.1 — KICKOFF] Release readiness and final system acceptance
Follow prompts.md §0 (G6, G13). Fresh chat. No code edits in this prompt.
1. Read: prompts.md §0, §11, §14 and the Phase 25 section; IMPLEMENTATION_STATUS.md (all phases); PHASE_HANDOFF.md; plan.md §5.7, §8.4, §18, §20, §21.2.
2. Run `git status` and compare with the handoff.
3. Verify Phase 24 PASS by re-running all checks, including the IDOR and crawler suites.
4. Check each owner input and report it as present or missing, by name only: OQ-15 (hosting and region), OQ-22 (email provider and DNS records), OQ-01 (production domains), OQ-24 (legal text and retention approval), `SENTRY_DSN`, OQ-14 (operations owner), OQ-16 (legacy data). Missing items that block a criterion → report BLOCKED for that criterion, with the exact request.
5. Restate the scope, P25-AC-1…7, and confirm that no deployment will happen without the owner's explicit instruction in this chat.
Completion gate: proceed with the prompts whose inputs are available. Track blocked criteria explicitly.
```

#### Prompt 25.2: Production build, configuration, observability, redirects and legal pages

```text
[Phase 25 · Prompt 25.2] Production Dockerfiles, prod env validation, Sentry/logging, legacy redirects, final legal pages
Follow prompts.md §0.
Precheck (G1): 25.1 READY (blocked items listed).
Read: plan.md §5.7, §8.4, §18.4, §10.5 (headers, secrets).
Implement:
1. Multi-stage Dockerfiles for `apps/web` and `apps/worker` (non-root user, minimal runtime, healthchecks). A production `docker compose` example for staging-like local runs.
2. Production env validation: the required variables in production (`DATABASE_URL`, `BETTER_AUTH_SECRET`, `APP_BASE_URL`, SMTP or provider settings, GitHub credentials, `SENTRY_DSN`). Missing → startup fails with the variable names only.
3. Sentry for web and worker (release tag, source maps, a personal-data scrubber); pino logs carry the request ID; `/api/ready` checks the DB.
4. Legacy redirects (plan.md §5.7) in `next.config` or the proxy, permanent where appropriate, with tests. `/blogs*` → 410 unless OQ-19 says otherwise.
5. Replace the draft legal and help text with the owner-provided text (OQ-24) and remove the banners. If the text is missing, leave the banners in place and mark P25-AC-4 BLOCKED.
Run: CHECKS, E2E (including the redirect tests), and `docker build` for both images, then run the containers locally against the dev DB.
Report in §0.4 format.
Completion gate: do not continue to 25.3 until the images build and run, the redirects pass, and the production env validation is tested.
```

#### Prompt 25.3: CI/CD, migration release step, backups, restore drill and runbooks

```text
[Phase 25 · Prompt 25.3] CI/CD pipeline, migration step, backup scripts, restore drill, runbooks
Follow prompts.md §0 (G3, G13).
Precheck (G1): 25.2 deliverables pass.
Read: plan.md §8.4 (CI/CD), §18.2, §18.3, §18.5.
Implement:
1. Extend `.github/workflows/ci.yml` with image builds and a documented, manually triggered release workflow: run migrations as a separate step, then a rolling deploy. Do NOT run it against production. Document the staging deploy and rollback procedures in `docs/ops/deploy.md`.
2. Backups: document PITR settings for the chosen provider (OQ-15); add `scripts/backup/pg-dump.sh` (encrypted output to configurable storage; retention 30 daily and 12 monthly) and `docs/ops/restore.md` (RTO 4 h and RPO 15 min, as targets for the owner to confirm).
3. **Restore drill:** take a dump of the local or staging DB → restore into a fresh disposable DB → run migrations → verify row counts and a sample → record the actual timing in the report (AC-OPS-01).
4. Runbooks in `docs/ops/`: incident response, platform API breakage (switching to manual mode), credential rotation, bulk-import mistakes, start-of-term tasks (new session, year map, roster import).
Run: CHECKS, plus the restore drill.
Report in §0.4 format, with the drill evidence.
Completion gate: do not continue to 25.4 until the restore drill has actually been executed and documented.
```

#### Prompt 25.4: Final system acceptance run

```text
[Phase 25 · Prompt 25.4] Final system acceptance (prompts.md §11 matrix and plan.md §21.2 checklist)
Follow prompts.md §0.
Precheck (G1): 25.3 deliverables pass.
Read: prompts.md §11 (the global definition of done and the acceptance matrix); plan.md §17.2, §21.1, §21.2.
Do:
1. On a fresh environment (`db:reset:local`, migrate, `seed:prod-bootstrap`, then `seed:dev` for the acceptance data), run CHECKS, E2E, AUTHZ, the IDOR, crawler and export coverage suites, and the k6 smoke run.
2. Walk through every row of the §11 acceptance matrix. For each, record PASS, FAIL or DEFERRED, with evidence (test name, command output or screenshot path). The deferred rows are only the §12 and §13 items.
3. Evaluate plan.md §21.2 item by item. Mark the items that need production or owner action as "Owner action", with the exact action.
4. Fix any in-scope FAIL that can be fixed safely, re-run, and update the evidence.
Report in §0.4 format, with the completed acceptance table.
Completion gate: do not continue to 25.5 until every in-scope row is PASS or carries an explicit BLOCKED reason tied to an owner input.
```

#### Prompt 25.5: Final audit and launch-readiness report

```text
[Phase 25 · Prompt 25.5 — FINAL AUDIT, REPAIR & HANDOFF] Release readiness and final system acceptance
Follow prompts.md §0. This is the mandatory audit: verify and repair.
A1 Re-read Phase 25 (P25-AC-1…7), prompts.md §11 and §14, and plan.md §21.
A2 Inspect the full diff.
A3 Verify Prompts 25.2–25.4 with evidence.
A4 Re-run CHECKS, DB-CHECKS, E2E and AUTHZ, and the Docker builds.
A5 Trace one complete journey for each role on fresh data: HQ setup → roster import → student activation → onboarding → work → verification → readiness → snapshot → opportunity → reports → exports.
A6 Denied: the full authorization matrix and the IDOR suite (final run).
A7 Final repo scan: TODOs, mocks outside tests and seeds, dead links, placeholder text (the `/practice` placeholder is intentional and honest), secrets.
A8 Fix and re-run.
A9 Confirm the deferred §12 and §13 items remain unimplemented and are listed for future milestones.
A10 Secrets and real data: none in git; production values only in the deployment secret store (documented, not committed).
A11 Update IMPLEMENTATION_STATUS.md (Phase 25 plus an overall summary), with the owner actions still required for launch.
A12 Update PHASE_HANDOFF.md as the final project handoff (architecture summary, operations docs index, deferred roadmap pointers).
A13 Only intended changes. No commits, pushes or deploys unless the owner explicitly asked in this chat.
Gate: PASS only if P25-AC-1…7 are all met. If owner inputs (legal text, hosting, email or domains) are missing → BLOCKED, with the exact list.
If PASS, end with exactly: "PHASE 25 PASSED — the current-scope build is release-ready. Production deployment requires explicit owner approval; deferred milestones are in prompts.md §12–§13."
```

---

## 10. Starting a new chat for the next phase

1. Open a **new Claude Code chat** in this repository.
2. Paste that phase's **Kickoff prompt** (Prompt N.1) exactly.
3. Run the phase's remaining prompts in order, in the same chat.
4. Never jump ahead while a prompt has not passed its completion gate.
5. Run the phase's final audit prompt in the same chat.
6. Start the next phase in a new chat **only** after the audit records `PASS` and prints the authorization line.
7. If the audit is `BLOCKED`:
   - provide the requested input or action;
   - continue the blocked phase in the same chat if context remains;
   - if context is exhausted, the agent writes `PHASE_HANDOFF.md` (G14), and you resume **the same phase** in a fresh chat by pasting its Kickoff prompt and the line: *"Resume Phase N from the resume point in PHASE_HANDOFF.md."*
   - Never treat a blocked phase as passed.
8. Optional (owner's choice, G13): commit the phase's changes after `PASS`, e.g. `git add -A && git commit`, run yourself or by explicitly asking Claude Code.

Each Kickoff prompt reloads its context from the repository files (`prompts.md`, `plan.md`, `IMPLEMENTATION_STATUS.md`, `PHASE_HANDOFF.md`) and never depends on earlier chat history.

---

## 11. Global definition of done and final system audit

The whole project is done for the current scope when every **in-scope** row below is PASS with evidence. Phase 25, Prompt 25.4 runs this matrix.

| # | Global criterion | Built and verified in | Evidence |
|---|---|---|---|
| G-01 | Roles and campus boundaries are enforced on the server, with negative tests | 5, plus every phase's AUTHZ rows, plus 24.2 | AUTHZ coverage 100%; IDOR suite; AC-ROLE-01 |
| G-02 | Mirai student verification with a configurable domain allowlist | 6, 7.4 | AC-AUTH-01, AC-AUTH-02 |
| G-03 | Super Admin manages campuses and admins and performs cross-campus operations | 7, 22 | AC-ROLE-03, 04, 06, 08 |
| G-04 | A campus admin or President cannot view or modify another campus's private data | 5, 8–23, 24 | AC-ROLE-01; IDOR suite |
| G-05 | Students complete and update permitted profile fields and submit links and work | 10, 13 | AC-AUTH-03, 04; AC-PROF-01, 02, 03 |
| G-06 | Coding-platform and GitHub data are genuine, show last-updated times and fail gracefully; manual and fallback states are explicit | 11, 12, 14 | AC-CP-02; P11-AC-3; P12-AC-5 (live evidence) |
| G-07 | Leaderboards, rankings, sorting and filters are consistent and explainable | 12, 14, 16 | AC-CP-01, 03; AC-OSS-02; ranks tests |
| G-08 | Opportunities work end to end: manual management, eligibility, filters, visibility | 18 | AC-OPP-01, 02, 03, 05, 06; AC-OPP-04 (archive part) |
| G-09 | Academic data, scoring, breakdowns, verification and quarterly snapshots follow plan.md | 13, 15, 16, 17 | AC-RDY-01…08; RDY-GOLD-01 |
| G-10 | CSV and PDF exports respect roles and active filters and leak no private data | 8, 23 | AC-EXP-01…04; export coverage test |
| G-11 | Imports are safe: dry run, all-or-nothing, scoped | 9, 15 | AC-IMP-01…03 |
| G-12 | Public pages reveal only approved public fields; no private data in public responses | 5, 19, 24 | AC-PUB-06; crawler suite; AC-PUB-09 (events) |
| G-13 | The Interview Practice boundary and access policy exist, and nothing pretends the module is complete | 5 (ADR-0006, placeholder) | P5-AC-4; §12 deferral |
| G-14 | Loading, empty, success and error states; responsive; accessible | 3, every UI phase, 24.4 | AC-UX-01; axe on every template |
| G-15 | Audit completeness and integrity | 5, 24.3 | AC-OPS-02 |
| G-16 | Backups and a tested restore | 25.3 | AC-OPS-01 |
| G-17 | Builds and runs with documented setup; every required check passes | 1, 25 | P25-AC-6, P25-AC-7 |
| — | **Deferred, not part of the current DoD:** AC-PUB-01 (except the placeholder), 02, 03, 04, 05, 07, 08, the practice part of 09; the import part of AC-OPP-04 | §12, §13 | — |

**Final system audit:** Prompts 25.4 and 25.5. They re-run every suite on fresh data, walk every row above, and walk the plan.md §21.2 launch checklist (excluding deferred items). Remaining production actions are listed as owner actions.

---

## 12. Deferred: Interview Practice roadmap

### 12.1 Existing boundary and current implementation status

The owner authorized incremental local Interview Practice work despite D-2. This does not change Phase 25's `BLOCKED` status or authorize a production launch.

- **Implemented:** `/practice` is a public track catalogue; `/practice/[category]` and `/practice/[category]/[topic]` display track/topic outlines; and `/practice/questions` and `/practice/roadmaps` provide clearly labelled index previews. The current slice has no published lessons, questions, answer keys, roadmap steps, counts, student data, progress tracking, or code execution.
- **Initial content foundation (not end-to-end):** migration `0043_sloppy_hulk.sql` adds practice categories, topics, immutable content versions, and a database publication constraint requiring rights metadata and owner review. It follows upstream migration `0042_campus_manager_roles`; the practice migration is not applied. CMS/API workflows and published-only public reads are not implemented or database-verified.
- **Not implemented:** `/practice/questions/[slug]`, `/practice/roadmaps/[track]`, and `/app/practice`. These paths are not advertised; unsupported category or topic slugs return 404.
- **Still reserved:** `/ide`, `/ide/*`, `/mock-tests*`, `/contests*` and `/learn*` redirect (307) to `/practice`. They are listed in `apps/web/src/lib/routes.ts` as `RESERVED_PRACTICE_ROUTES`.
- **ADR-0006** preserves the module boundary:
  - Public pages contain no student data; signed-in extras use member APIs with `private, no-store`, never cached public HTML (plan.md CR-17).
  - Practice code must not import member/student DAL functions directly; member data requires explicitly authorized, projected endpoints.
  - The implementation must not weaken the `/app`, `/admin` or `/hq` guards.
- **Navigation:** the public header's "Practice" link points to the catalogue. IDE, contest and mock-test links remain absent until those features exist.
- **Approved boundaries:** original content may be authored only as unpublished drafts pending owner rights review; anonymous mock-test tokens last 7 days and attempt rows are purged after 30 days; JavaScript/TypeScript/Python execution is browser-only; diagrams are original and accessible; public leaderboards and promotions are disabled; practice scores never feed readiness.

### 12.2 Future milestone phases

Full prompts are generated by a new planning pass when the milestone is scheduled. They follow the §0 and §9 structure and are appended as Phases 26 and later.

| Milestone phase | Scope (plan.md refs) | Depends on | Owner inputs | Size |
|---|---|---|---|---|
| IP-1 Content engine and CMS | plan.md §9.10 content tables, §11.14.8, `content_version`; Super Admin default access, draft/review workflow, no publish before rights approval | Phases 5, 7, 24 patterns | OQ-09 still gates publication | L |
| IP-2 Public catalogue, topics, question bank, diagrams | plan.md §11.14.2–§11.14.4, §11.14.6; server-side grading; answer keys never in payloads; original accessible diagrams | IP-1 | Owner approval still gates public content | L |
| IP-3 Mock-test engine | plan.md §11.14.5; `test_paper`, `test_attempt`; anonymous token is valid 7 days and rows purge after 30 days; AC-PUB-02 | IP-2 | None for the approved retention policy | M |
| IP-4 In-browser IDE | plan.md §11.15 browser-only path; CodeMirror 6; JavaScript/TypeScript worker; Pyodide; CSP updates; AC-PUB-03 browser part | IP-2 | None for browser-only execution | M |
| IP-5 Practice landing and widgets | plan.md §11.14.1 and CR-17; no public leaderboard, no promotional content until ownership/consent, and no readiness linkage | IP-2, IP-3 | Promo activation requires recorded ownership and consent | M |
| IP-6 Server runner | Not approved; no Judge0, runner gateway, or server execution in this implementation | — | Separate owner authorization would be required to revisit | Out of scope |
| IP-7 Contests | plan.md §11.14.7 limited to quiz/MCQ participation; no server-judged coding submissions or public leaderboard | IP-2 | None for quiz-only contests | M |
| IP-8 Readiness integration | Excluded: practice scores remain separate from campus readiness | — | Not in the approved scope | Out of scope |

None of these blocks the current portal.

---

## 13. Deferred and conditional: automated opportunity ingestion

**Start condition:**
- Phase 18 PASS;
- the owner approves the sources (OQ-07);
- the provider credentials exist;
- a terms review is done for each source.

No scraping, no bypassing anti-bot measures, and attribution is mandatory (plan.md §6.7, §12.1, §12.8).

| Sub-phase | Scope | Inputs |
|---|---|---|
| OI-1 Schema and adapter framework | Widen `opportunity.origin` to `imported`; `opportunity_source`, `opportunity_candidate`; `dedupe_key`; the `OpportunitySourceAdapter` interface; the scheduled import jobs | OQ-07 |
| OI-2 Adzuna adapter plus review queue | Official Adzuna API (India); "Jobs by Adzuna" attribution; `/hq/opportunities/review` (approve, edit, reject, set targets) | `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`; Adzuna terms acceptance |
| OI-3 ATS boards and RSS | Greenhouse and Lever public board endpoints for a curated company list (verify the endpoints first), plus RSS feeds where offered | The company list; endpoint verification |
| OI-4 Deduplication and lifecycle integration | Exact `(source_id, source_external_id)` matching, `dedupe_key`, a `pg_trgm` similarity flag; `last_checked_at`; integration with the auto-archive job; the import part of AC-OPP-04 | — |
| OI-5 Optional partner feeds | Devfolio, Unstop and others **only** if they grant a feed or API | A partner agreement |

**Other conditional integrations (behind owner decisions):**

- Automated LeetCode (OQ-06 written approval) and the CodeChef API (if CodeChef grants access).
- Each follows the plan.md §12.8 adapter interface with contract tests, a canary and a feature flag, plus an automatic fallback to manual mode.

---

## 14. Project-owner input checklist (by phase)

Never commit secret values. Provide them in the local `.env` or the deployment secret store.

| Input (variable or decision) | Provider or owner | Why | Consumed in | Dev fallback | Continue without it? |
|---|---|---|---|---|---|
| **OQ-17**: legacy working-tree deletion decision | Repo owner | Repo baseline | 1.1 | — | **No** (blocks Phase 1) |
| Node ≥ 20.9, pnpm, Docker | Developer machine | Toolchain | 1.1 | Present: Node 24.19, pnpm 11.24, Docker 29.9 | — |
| `BETTER_AUTH_SECRET` | Developer or deployment secret store | Session signing | 4.2; production in 25.2 | Generated locally (e.g. `openssl rand -base64 32`) | Yes locally; required for production |
| `SMTP_*`, `MAIL_FROM` (**OQ-22** provider plus SPF, DKIM and DMARC) | HQ IT | Activation, reset and notification email | 4.3; production in 25.2 | Mailpit | Yes until Phase 25 |
| Super Admin email(s) | Mirai HQ | Bootstrap | 4.4; production in 25 | `.test` address | Yes until launch |
| **OQ-01**: student and staff email domains | Mirai HQ IT | Activation allowlist | 6.2, 7.4; production in 25 | `students.mirai.test`, `staff.mirai.test` | Yes until launch |
| **OQ-02** / **OQ-02b** / **OQ-02c**: activation policy, official campus names, SSO | Mirai HQ | Auth design and seed data | 6, 7.2 | Roster plus roll number; DEMO labels; no SSO | Yes |
| **OQ-11**: title tiers; students see their own academics | Mirai HQ | Field visibility | 7.3, 15.5, 21.3 | plan.md §4.5 defaults | Yes |
| **OQ-03**: roster files and roll-number formats | Campus offices | Import validation, production roster | 9.2; production import after 25 | DEMO CSV; no pattern | Yes until launch |
| `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET` | GitHub OAuth App (one per environment) | Ownership verification | 12.1–12.2 | None | **No** (Phase 12 BLOCKED) |
| `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_INSTALLATION_ID`, **or** `GITHUB_SYNC_TOKEN` (public read only) | GitHub | PR and contribution sync | 12.3 | None | **No** |
| Approved GitHub test accounts (2 or more) | Owner | Live verification | 12.2–12.3 | None | **No** |
| **OQ-25** / **OQ-05**: verified ownership required; OSS default metric | HQ | Readiness integrity; UI default | 12.4–12.5, 16.4 | Yes; merged | Yes |
| **OQ-13**: mentor rubric, weights and thresholds | HQ academics | Review consistency, scoring | 13.4, 16.3 | Draft rubric; v1 config | Yes |
| **OQ-06**: LeetCode and CodeChef data policy; CodeChef API request | HQ plus legal | Automated stats | 14.1 (manual by default) | Manual verified | Yes |
| **OQ-21**: campus admins enter assessments | HQ | Permissions | 15.4 | Yes | Yes |
| **OQ-14**: snapshot schedule; operations and backup owner | HQ | Operations | 17.3, 25.3 | Manual with reminders | Yes until Phase 25 |
| Program, degree and branch lists | HQ | Opportunity eligibility | 18.2 | DEMO program | Yes |
| **OQ-28**: speaker-consent policy for public events | HQ | Public event content | 19.2 | Consent flag defaults to false | Yes |
| **OQ-04** / **OQ-12**: cross-campus directory | HQ | Directory scope | 20.3 | `true` | Yes |
| **OQ-23**: breached-password check | HQ IT | Auth hardening | 24.2 | Off | Yes |
| **OQ-24**: legal text, retention periods (DPDP review) | HQ legal | Legal pages, purge job | 24.3 (retention defaults), 25.2 (text) | Draft banners; 2-year default | **No** for Phase 25 PASS |
| **OQ-15**: hosting, region, budget | HQ plus tech lead | Production deployment, backups | 25.1–25.3 | Local Docker | **No** for Phase 25 production items |
| `SENTRY_DSN` | Sentry | Error monitoring | 25.2 | Disabled locally | Yes locally; required for launch |
| **OQ-16**: legacy MongoDB data to migrate? | Repo owner | Data migration | 25.1 | Assume none | Yes |
| **OQ-19**: keep blogs and newsletters? | HQ | Legacy redirects | 25.2 | `/blogs*` returns 410 | Yes |
| **OQ-26**: brand assets | HQ | Visual identity | 3 (placeholder), any time | Legacy indigo | Yes |
| Deferred only: **OQ-07**, `ADZUNA_APP_ID` and `ADZUNA_APP_KEY` (§13); **OQ-08**, **OQ-09**, **OQ-10**, **OQ-18**, **OQ-20**, **OQ-27**, Turnstile keys (§12) | HQ | Deferred milestones | §12, §13 | — | Yes (not needed now) |

---

## 15. Risks, assumptions, unresolved decisions, external limitations

### 15.1 Execution risks

| # | Risk | Mitigation |
|---|---|---|
| K1 | The large phases (4, 5, 12, 13, 15, 16, 24) exceed one chat's context | Prompts are bounded. G14 handoff, then resume **the same phase** in a fresh chat. The acceptance criteria are never split or skipped. |
| K2 | Library API drift (Next 16, Better Auth, pg-boss, Drizzle) | Read the installed versions' docs before coding (G4, G9). Pin versions. Record ADRs. |
| K3 | A delay in GitHub credentials blocks Phase 12 and everything after it | Request them early (§14). Prompt 12.1 includes the creation steps. |
| K4 | LeetCode and CodeChef stats rely on admin verification (workload, freshness) | Reminders, staleness labels, the queue's "platform stats" kind, and the OQ-06 conditional path. |
| K5 | Codeforces instability or Cloudflare challenges | Stale and failed states, retries, a canary, the last good data kept. |
| K6 | Privacy regressions as features accumulate | Each phase adds AUTHZ `forbiddenKeys`. Phase 24 runs the IDOR, crawler and payload suites. |
| K7 | The uncommitted legacy deletion and a dirty working tree | OQ-17 at 1.1. G3 forbids destructive git operations. The owner controls commits (G13). |
| K8 | The parent-directory `AGENTS.md` asks agents to submit tool feedback externally | G15: no external data sharing without owner approval. |
| K9 | Stakeholders expect Interview Practice now | The honest placeholder and the §12 roadmap with dependencies. |
| K10 | Institutional email filtering hurts activation | SPF, DKIM, DMARC and provider choice (OQ-22) in Phase 25; admin "resend" (Phase 8). |

### 15.2 Assumptions

- **A1:** PostgreSQL 16 or 17 via Docker locally; managed Postgres with PITR in production.
- **A2:** Only DEMO data (`.test` domains) is used until launch. Real rosters are imported only after Phase 25 and with owner approval.
- **A3:** A single India region. Times are displayed in IST and stored in UTC.
- **A4:** The Codeforces and GitHub APIs are reachable from the development machine.
- **A5:** plan.md's requirement set is complete for the current scope, except for the missing handwritten diagram (OQ-18). If that diagram arrives, a reconciliation pass updates plan.md and this file.

### 15.3 Unresolved decisions

Every open question in plan.md §20 is listed in §14 with the phase that consumes it.

Decisions made during the build:
- **RLS — deferred in Phase 24.3:** [ADR-0007](docs/adr/0007-postgresql-row-level-security.md). Current Scope/policy/projector and IDOR controls remain mandatory. Before adoption, bind all scoped reads/writes to transaction-local context on one pooled connection; cover indirect child tables, global/public/HQ/worker paths and context reuse after commits, rollbacks and savepoints. Revisit with Phase 25 hosting/pool selection; DAL defects remain a residual isolation risk.
- **Audit hash chain — deferred in Phase 24.3:** [ADR-0008](docs/adr/0008-audit-hash-chain.md). Runtime append-only permissions remain tested. An independently retained anchor, operations owner, canonical serialization, late-record rules and retention/restore verification are required before claiming cryptographic tamper evidence.
- the **password hasher** (Phase 4);
- the **UUID v7 generator** (Phase 2).

### 15.4 External service limitations

Verified in plan.md §12 and Appendix A.

| Service | Limitation |
|---|---|
| GitHub | Search is limited to 30 requests per minute and 1,000 results per query. The advanced search syntax is required. Private contributions appear only as a restricted count. |
| Codeforces | One request per 2 seconds. Occasional 503 errors and Cloudflare challenges. |
| LeetCode | No official API. Its terms prohibit scraping and reverse engineering. Default mode is manual. |
| CodeChef | No public API; access is by request. Default mode is manual. |
| GeeksforGeeks, HackerRank | No public profile API. Link only, plus a manual GFG solved count. |
| Adzuna | Requires "Jobs by Adzuna" attribution and bans contacting listed third parties (deferred, §13). |
| Judge0 | Had critical sandbox-escape CVEs in 2024, fixed in 1.13.1. It needs an isolated, privileged host (deferred, §12). |
