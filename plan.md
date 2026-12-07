# Campus MSOT Super Portal: Implementation Plan

| | |
|---|---|
| **Status** | Planning complete; implementation has not started |
| **Plan date** | 2026-11-27 |
| **Audience** | Engineers implementing the portal, Mirai HQ product owner, campus stakeholders |
| **Source of requirements** | *Master Planning Prompt: Campus MSOT Super Portal* (the "master prompt"), plus the legacy code at commit `9b79ad9` |
| **Repository** | `campus_msot_org` (this repo) |

> **Update 2026-12-07 (ADR-0009, prompts.md D-8):** Docker is removed. Database and file storage
> are Supabase only and the web app is hosted on Vercel. Where this plan mentions Docker, Compose,
> container images or Docker-based backups, ADR-0009 applies instead.

**How to read this plan**

- Requirements have stable IDs such as `AUTH-03` or `RDY-07` (see §3.3). Tasks in §16 and tests in §17 cite these IDs.
- Each statement is tagged with its kind:
  - **[Confirmed]** is a requirement from the master prompt.
  - **[Recommended]** is a design decision this plan makes.
  - **[Constraint]** is a technical or external limit that was verified.
  - **[Assumption]** is something taken as true until an owner says otherwise.
  - **[Open]** is an unresolved decision, tracked in §20.
- External API facts were checked against public sources on 2026-11-27 (see Appendix A). Anything not verified is marked "verify in Phase 0".

---

## Table of contents

1. [Executive summary and product goals](#1-executive-summary-and-product-goals)
2. [Existing repository audit](#2-existing-repository-audit)
3. [Consolidated requirements and conflict resolutions](#3-consolidated-requirements-and-conflict-resolutions)
4. [Personas, roles, permission matrix and data-scope rules](#4-personas-roles-permission-matrix-and-data-scope-rules)
5. [Information architecture and route map](#5-information-architecture-and-route-map)
6. [User flows](#6-user-flows)
7. [Recommended technology stack](#7-recommended-technology-stack)
8. [System architecture and deployment](#8-system-architecture-and-deployment)
9. [Data model](#9-data-model)
10. [Authentication, authorization, privacy and security design](#10-authentication-authorization-privacy-and-security-design)
11. [Module-by-module feature plan](#11-module-by-module-feature-plan)
12. [External integration feasibility matrix](#12-external-integration-feasibility-matrix)
13. [Readiness scoring and quarterly snapshots](#13-readiness-scoring-and-quarterly-snapshots)
14. [CSV import, filtered CSV/PDF export and audit logging](#14-csv-import-filtered-csvpdf-export-and-audit-logging)
15. [UI/UX system, responsiveness, accessibility and reference interpretation](#15-uiux-system-responsiveness-accessibility-and-reference-interpretation)
16. [Phased implementation roadmap](#16-phased-implementation-roadmap)
17. [Testing strategy and acceptance checklist](#17-testing-strategy-and-acceptance-checklist)
18. [Performance, reliability, backups, observability and operations](#18-performance-reliability-backups-observability-and-operations)
19. [Risks, mitigations and edge cases](#19-risks-mitigations-and-edge-cases)
20. [Open questions and configuration values](#20-open-questions-and-configuration-values)
21. [Definition of Done and launch checklist](#21-definition-of-done-and-launch-checklist)
- [Appendix A: Sources checked](#appendix-a-sources-checked)

---

## 1. Executive summary and product goals

### 1.1 What we are building

**Campus MSOT Super Portal** is one web application for every Mirai School of Technology (MSOT) campus. It has four surfaces that share one codebase and one database:

| Surface | Who can use it | Purpose |
|---|---|---|
| **Interview Practice** (public) | Anyone, with no login, free | Learning paths, question bank, diagrams, online IDE, free mock tests, public contests |
| **Member Portal** | Verified Mirai students who have completed their profile | Dashboard and readiness score, programming leaderboards (LeetCode, Codeforces, CodeChef), Open Source Tracker, opportunities, student directory and profiles, own work submissions |
| **Campus Admin Console** | Campus Manager, Faculty Coordinator, President, Vice President, each limited to one campus | Students, verification queue, campus opportunities and events, campus rankings and analytics, imports and exports |
| **Mirai HQ Console** | Super Admins (professors, authorities, central admins) | Every campus; admin assignment; academic marks; readiness configuration and snapshots; global content and settings; cross-campus reports |

### 1.2 Product goals and success measures

| Goal | Measure, to be confirmed by the owner |
|---|---|
| G1. A single source of truth for student readiness across campuses | 100% of active students are on the roster; at least 90% activate within 4 weeks of launch |
| G2. Measurable growth in coding and open-source practice | Quarter-over-quarter increase in verified problem points and merged external PRs per cohort |
| G3. Fast, fair verification of student work | Median time from submission to decision under 7 days |
| G4. Opportunities that reach eligible students | Every opportunity carries deadline, compensation and eligibility metadata; an expired listing is archived within 24 hours |
| G5. Free public interview preparation that builds MSOT's brand | Public practice pages are indexable; no login wall; the IDE and mock tests work anonymously |
| G6. Privacy by default | Zero student data reachable anonymously; zero cross-campus leaks in automated authorization tests |

### 1.3 Headline recommendations

1. **Replace the legacy stack rather than extend it.** The legacy code has five structural problems:
   - Anyone can register as an admin.
   - Admins are not limited to their own campus.
   - Student data is public.
   - It uses image uploads.
   - Campuses are hard-coded enums.

   Rebuild as a **TypeScript modular monolith in a pnpm workspace**:
   - a **Next.js 16** web app;
   - a **separate worker process** for background jobs;
   - **PostgreSQL** as the single database, accessed through **Drizzle ORM**;
   - **Better Auth** for sessions;
   - **pg-boss** for jobs.

   The legacy UI ideas, theme tokens and page structure carry over. See §2 and §7.
2. **Enforce authorization in one server-side Data Access Layer (DAL).** Every query takes a typed `Scope` that only the authz module can build. Every response goes through a field allowlist for its audience (§10).
3. **Use official APIs only, and fall back honestly where there are none.** Each platform gets a different approach:
   - **GitHub** and **Codeforces** have official APIs, so they sync automatically.
   - **LeetCode** has no official API, and its Terms of Service prohibit scraping. **CodeChef** has no public API. These two get admin-verified manual stats by default. An automated adapter can be switched on only after an explicit owner decision (OQ-06).
   - **GeeksforGeeks** and **HackerRank** are link-only, plus manual counts where scoring needs them.
4. **Run untrusted code in two stages:**
   - **Phase 5a:** run code in the visitor's browser (JavaScript in a Web Worker, Python via Pyodide). This involves no server risk.
   - **Phase 5b:** self-host **Judge0 CE ≥ 1.13.1** on a dedicated, isolated VM with networking disabled. This adds C, C++, Java and hidden-test judging.
5. **Make readiness scoring a pure, versioned, deterministic engine.** It lives in `packages/core/scoring`. HQ edits its configuration through a validated settings UI, and every snapshot records the config version it used.

### 1.4 Launch blockers

Full detail is in §20.

- **OQ-01:** the exact Mirai student email domain(s). The requester's own address uses **`msot-hiet.org`**, which is evidence of at least one domain. Other campuses may use different domains, so the list is unconfirmed. This blocks production activation only, not development.
- **OQ-02:** the activation policy (roster plus roll number plus email verification is recommended) and the actual roster data per campus.
- **OQ-06:** the data-collection policy for LeetCode and CodeChef stats. This blocks automated adapters only; the manual path is unblocked.
- **OQ-08 / OQ-15:** hosting and budget for the isolated code runner. This blocks Phase 5b only.
- **OQ-09:** ownership and licensing of Interview Practice content. This blocks the public content launch, not the engine.

---

## 2. Existing repository audit

### 2.1 State of the working tree (important)

> **[Constraint]** On 2026-11-27, **84 of the 85 tracked files are deleted from the working tree, and the deletions are not committed.** Only `.gitignore` remains. The last commit `9b79ad9` ("Convert client submodule to regular directory") still contains the full legacy application. This audit reads the code from `HEAD` through `git show`, and nothing was restored. **[Open: OQ-17]** The owner should confirm whether the deletion was intentional, for a clean start, or accidental. **[Recommended]** Start the new monorepo in this repository and tag the legacy commit as `legacy-v0` so it stays available for reference.

Status of the reference material:

- **InterviewBit screenshot:** the owner supplied a screenshot of `interviewbit.com/practice/` on 2026-11-27. §11.14.1 and §15.5 interpret it. The live site refuses automated fetches (HTTP 403), so the screenshot is the only reference used.
- **Handwritten requirements diagram:** still **not present** (OQ-18).
- **Older "Campus MSOT specification":** not present either. The master prompt carries forward its content.

### 2.2 Legacy stack at `9b79ad9`

| Area | Legacy implementation |
|---|---|
| Layout | Two separate npm projects: `client/` and `server/`. No workspace tooling, and npm lockfiles in both. |
| Frontend | Next.js 16.2.6 (App Router), React 19.2.4, Tailwind CSS v4 (CSS-variable theme, no config file), `lucide-react`. 22 pages, all client components that fetch data in `useEffect`. Netlify config (`client/netlify.toml`). |
| Backend | Express 4, Mongoose 8 (MongoDB), JWT (`jsonwebtoken`, 7-day tokens), `bcryptjs`, multer, optional Cloudinary. Runs as `ts-node-dev`. |
| Data | 10 Mongoose models: User, Campus, Club, Event, Opportunity, Leaderboard, Blog, Newsletter, Community, Card. A startup seeder inserts campuses, communities, cards, 4 clubs per campus, 4 events per campus and a default `system_lead` user. |
| Auth on the client | The JWT and user object are kept in `localStorage`. The admin layout guards routes on the client side only. |
| Notes for agents | `client/AGENTS.md` warns that this Next.js version has breaking changes compared with older versions; read `node_modules/next/dist/docs/` before writing code. Keep this warning in the new repo's agent notes. |

### 2.3 Defects that block reuse

| # | Defect (file at `HEAD`) | Severity | Consequence for the new system |
|---|---|---|---|
| L1 | `POST /api/auth/register` accepts `role` and `campus` from the request body, and the register page offers "Campus Admin" (`server/src/controllers/authController.ts`, `client/src/app/register/page.tsx`) | **Critical** | Anyone can make themselves an admin. Public self-registration is removed entirely and replaced by roster activation (AUTH-02). |
| L2 | `campus_admin` is checked by role only. Clubs, events, opportunities, cards and campuses can be changed for **any** campus (`server/src/routes/*Routes.ts`). | **Critical** | Tenant scoping must happen in the DAL (§10.3). |
| L3 | Profiles (`GET /api/auth/profile/:username`), leaderboards and opportunities are publicly readable | **High** | Violates PRIV-01. These move behind member authentication. |
| L4 | A hard-coded fallback JWT secret appears in two files, and a 7-day bearer token sits in `localStorage` with no way to revoke it | **High** | Replaced by DB-backed sessions in HttpOnly cookies (AUTH-06). |
| L5 | The seeder creates a `club_admin` called `system_lead` with a password visible in source | **High** | No default credentials. A Super Admin is bootstrapped through a CLI (§10.1.6). |
| L6 | `POST /api/leaderboard/sync` writes `Math.random()` stats | **High** | Real adapters, with honest data states (CP-08). |
| L7 | `POST /api/upload` stores images on local disk or Cloudinary | **Medium** | Out of scope. Links only (PRIV-06). |
| L8 | Campus slugs are hard-coded enums in models, middleware, seeder and client | **Medium** | Campuses become data-driven (CAMP-01). |
| L9 | No input validation, no rate limiting, open CORS, mass assignment possible in profile update | **Medium** | Zod validation, rate limits and explicit field allowlists (SEC-*). |
| L10 | Placeholder data: admin dashboard stats are hard-coded (e.g. `usersCount: 142`) and `/hackathons` is a mock array | **Low** | Replaced by real queries. |

### 2.4 What can be reused

| Reusable | How |
|---|---|
| Theme tokens in `client/src/app/globals.css` (`--background`, `--foreground`, `--card-bg`, `--card-border`, `--primary` (indigo), `--text-muted`, a `.dark` class, Tailwind `@theme inline`) | Becomes the base of the design system. Status and semantic colours are added (§15.1). |
| Information architecture ideas: campus pages, clubs, communities (technical roadmaps), blogs, profile sections (skills, projects, certifications, coding profiles, social links, achievements), an admin sidebar | The concepts carry over into the new route map (§5). Community "contribution guides" become public Practice roadmaps. |
| Seed content: campus descriptions, community roadmaps and resources, club names (Kaizen Tech, Nexcell, Khel Society, Malhar) | Used as **dev/test seed data** only. Faculty names and emails in the seed are placeholders. Do not ship them to production without confirmation. |
| Profile field shape from the `User` model (`codingProfiles`, `socialLinks`, `projects`, `certifications`, `achievements`) | Normalised into the relational model (§9). |
| The Leaderboard total-score formula idea | Superseded by the configurable readiness engine (§13). |

### 2.5 What must change (summary)

| Topic | Change |
|---|---|
| Package manager | npm → **pnpm** workspace |
| Database | MongoDB → **PostgreSQL** (relational integrity, transactions, constraints; see §7.3) |
| Architecture | Two separate apps → **one Next.js app with a server-side DAL, plus a worker** |
| Auth | localStorage JWT → **HttpOnly session cookies, roster activation, email verification, MFA for HQ** |
| Authorization | Client-side guards and a role-only check → **role, campus scope, ownership and field-level policy in one DAL** |
| Files | Uploads → **URLs and metadata only** |
| Data freshness | Random stats → **adapters, sync state and stale indicators** |
| Modules to add | Interview Practice, readiness, academics, verification, imports and exports, audit, HQ console |
| Legacy modules | Blogs and newsletters are not in the master prompt. **[Recommended]** Keep them as an optional, member-only module after launch (OQ-19). Clubs and events are kept, scoped by campus. |

---

## 3. Consolidated requirements and conflict resolutions

### 3.1 Precedence rule

**[Confirmed]** The order of precedence is:

1. The latest explicit decisions in the master prompt.
2. The detailed requirements in the master prompt, including the inherited spec.
3. The reference images.
4. Where real ambiguity remains, the recommended default, which is recorded as **[Open]**.

### 3.2 Conflict resolutions

| ID | Conflict | Resolution |
|---|---|---|
| CR-01 | The older spec or legacy code put practice behind login, or gated it | **Interview Practice is fully public and free.** Logging in only adds optional progress tracking. |
| CR-02 | The older spec let campus admins edit academic marks | **Only Super Admin** creates or edits academic marks, percentages, SGPA/CGPA, MST/UT, attendance and backlogs. Campus admins see only the summaries their role allows. |
| CR-03 | The legacy code showed all-campus public leaderboards | A student's default (and maximum, unless HQ enables more) ranking scope is **their own campus and batch cohort**. Campus admins see their own campus. HQ sees everything. |
| CR-04 | Legacy profiles, opportunities and leaderboards were public | All are **members-only** and marked noindex (PRIV-01). |
| CR-05 | Legacy image uploads | **No binary uploads.** URLs and metadata only. CSV import files are parsed in memory and never stored as files (§14.1). |
| CR-06 | Legacy self-registration with a chosen role | **No public sign-up.** Roster plus domain plus email verification. Staff accounts are created by Super Admin. |
| CR-07 | The Open Source ranking is described both as "PR count" and as "open PRs" | Rankings get a **metric selector**: merged, total qualifying, open, or closed-unmerged. **[Recommended] The default is merged qualifying PRs**, because it matches readiness and resists spam. All four counts are always shown separately. The readiness score uses **verified merged external PRs** only. See OQ-05. |
| CR-08 | Whether a project needs a GitHub link | A **live or deployed URL is required. The repository URL is optional.** |
| CR-09 | Campus admin titles versus the President's "full capabilities" | All four titles share **one operational permission set**. **[Recommended]** Visibility of sensitive fields (phone, raw academic data) is **tiered by title**: staff titles see academic summaries, while student-officer titles (President and VP) by default do not see their classmates' raw academic data. HQ can configure this (OQ-11). |
| CR-10 | Events appear both in practice and in opportunities | Events live in Opportunities/Events. Interview Practice only links to programme pages that are intentionally public. |
| CR-11 | Cross-campus profile browsing versus cohort-only rankings | **[Recommended]** Verified students can see the *permitted profile fields* of students on every campus (an HQ toggle). Rankings stay limited to the cohort (OQ-04, OQ-12). |
| CR-12 | Campus naming: "Rathinam · Bangalore" | The seed uses slug `bangalore` with label "Rathinam · Bangalore (confirm)". This needs confirmation, because Rathinam institutions are generally associated with Coimbatore (OQ-02b). |
| CR-13 | Hackathons appear both as an opportunity category and as student achievements | These are separate entities. An **Opportunity** (category `hackathon`) is a listing. A **HackathonEntry** is a student's verified participation and result, which feeds readiness. |
| CR-14 | Public mock tests versus readiness assessment scores | These are separate. Readiness uses officially entered or proctored **AssessmentScore** records. Public mock-test attempts do **not** feed readiness unless HQ flags a test paper as `counts_for_readiness` and the student takes it signed in during a scheduled window (OQ-20). |
| CR-15 | The master prompt is silent on who enters non-academic readiness test scores (aptitude, mock interview, GD, DSA, OS, DBMS, CN, OOP, SD) | **[Recommended]** Campus admins can enter these for their own campus. They are not academic marks. HQ can turn this off (OQ-21). |
| CR-16 | The InterviewBit reference has an **Events** item in its top navigation, while the master prompt says events belong to Opportunities/Events | **[Recommended]** Add a public **Events** nav item that links to `/events`. That page lists **only** events HQ has marked `visibility = public` (webinars, open contests, programmes), with no student data. Campus and member events stay in `/app/events`. This satisfies "link only to intentionally public programme pages". |
| CR-17 | The InterviewBit practice page locks "Your Progress" behind sign-in, and shows a **public leaderboard with real names** plus blurred rows behind a "Sign in to view" lock | **[Recommended]** We deliberately depart from the reference on both points. **Progress works anonymously**, from `localStorage` (practice must never be gated, PUB-01). The **public leaderboard widget shows no real student names**: it shows opted-in contest display names, or nothing. Signed-in verified students see their *cohort* practice leaderboard, loaded client-side from a no-store member API. Locked teasers use placeholder skeleton rows and never blurred real data (PRIV-01, PRIV-03). See OQ-27. |

### 3.3 Requirement register

The codes below are used throughout. Each line points to the section of the master prompt it condenses.

**Public practice: PUB / IP**

| ID | Requirement |
|---|---|
| PUB-01 | Anonymous visitors can use all of Interview Practice: topics, resources, diagrams, IDE, mock tests and contests. No login wall. (MP §2.1, §9) |
| PUB-02 | Landing, about, help and legal pages are public. |
| IP-01 | A topic catalogue with search, category, difficulty and progress indicators across DSA, languages, web, databases, CS fundamentals, backend, system design, aptitude and role roadmaps. (§9.1) |
| IP-02 | Topic pages with explanation, examples, diagrams, questions, difficulty, tags, hints and editorials. |
| IP-03 | A searchable question bank: coding, MCQ and short-answer questions, with topic and company tags where licensing allows. Filters for topic, difficulty, language, completion and type. Content is editable without code. (§9.2) |
| IP-04 | Coding questions have a statement, constraints, I/O format, sample tests and **hidden** tests. |
| IP-05 | An online IDE with editor, language selector, run/submit, stdin and output, error output and keyboard access. (§9.3) |
| IP-06 | Untrusted code runs isolated from the web app, with CPU, memory, time, network and filesystem limits, rate limits and abuse prevention. |
| IP-07 | Free mock tests: topic-wise, full-length, DSA, aptitude, CS fundamentals and system design. Timer, navigation, mark-for-review, submit confirmation, and a result analysis covering score, accuracy, time, breakdown and topic strengths. Practice mode and timed mode are distinct. Anonymous results last for the session; verified students can keep a history. (§9.4) |
| IP-08 | Original, accessible, responsive diagrams for DSA, OS, DBMS, CN, OOP and system design, with an authoring model. (§9.5) |
| IP-09 | Public contests: listing, times, rules, problems, timer, submission state, score and leaderboard. Anonymous play uses display names, and real names appear only by opt-in. Abuse limits and tie-breaking. (§9.6) |
| IP-10 | Navigation: Practice · Resources/Learn · Contests · Online IDE · Free Mock Tests. HQ and content editors manage the content. (§9.7) |
| IP-11 | Original MSOT branding. No copied InterviewBit assets or text. |

**Authentication and onboarding: AUTH / PROF**

| ID | Requirement |
|---|---|
| AUTH-01 | A student sign-in is allowed only from configurable allowed Mirai domain(s). (§4.1) |
| AUTH-02 | A roster or invitation record matching campus and batch is required. No arbitrary self-registration. |
| AUTH-03 | Email verification and account activation. |
| AUTH-04 | Modern password hashing, secure sessions (HttpOnly, Secure, SameSite), rate limits, safeguards on reset and verification. |
| AUTH-05 | Logout and revocation of sessions. |
| AUTH-06 | Staff and admin accounts are created and assigned only by Super Admin. |
| PROF-01 | Required before member modules unlock: name and email (roster), campus, batch and roll number (roster), **GitHub URL, LinkedIn URL, Resume URL and LeetCode handle**. (§4.2) |
| PROF-02 | Optional: Codeforces, CodeChef, GFG, HackerRank, portfolio, other links, bio, skills, track, phone (privacy-controlled). |
| PROF-03 | URL validation per platform. Handles and canonical links are normalised. |
| PROF-04 | The profile gate never blocks Interview Practice. |
| PROF-05 | Students can edit only student-controlled fields. Roster and admin fields are locked. Academic fields are editable by Super Admin only. (§4.3) |
| PROF-06 | Profiles open as a modal or drawer **and** as a shareable internal route that requires verified access. Allowed fields only. Safe external links. (§5.1) |

**Work items: WORK**

| ID | Requirement |
|---|---|
| WORK-01 | Projects: title, short and long description, category, role, tech tags, **live URL required**, repo URL optional, demo video, real-users indicator, team, dates, review status, mentor rating. (§5.2) |
| WORK-02 | Achievements and certificates as metadata plus a URL, with issuer, dates, result, category and proof link. (§5.3) |
| WORK-03 | Verification status. Only verified items count, and only verified items are labelled verified. |
| WORK-04 | Students can edit or delete items while pending or rejected. A verified item goes through a controlled correction flow. Editing returns it to review. (§12.3) |

**Competitive programming: CP**

| ID | Requirement |
|---|---|
| CP-01 | A Programming area with tabs for LeetCode (the default), Codeforces and CodeChef. (§6) |
| CP-02 | LeetCode fields: total solved, E/M/H, contest rating and rank, contests, max rating, streak or calendar, badge, URL, last fetched. |
| CP-03 | Codeforces fields: rating, max rating, rank title, solved, contests and recent performance, URL, last fetched. |
| CP-04 | CodeChef fields: rating, highest rating, stars, solved, contests, URL, last fetched. |
| CP-05 | A ranking per platform on its own metric. Ratings are never compared across platforms. |
| CP-06 | Filters: campus, year and batch (by role), name, rating, solved, tier. |
| CP-07 | Scope: student sees own campus and batch cohort; campus admin sees own campus; Super Admin sees all. Clicking a row opens the profile with allowed fields. |
| CP-08 | Honest data states: not linked, not available, last updated, stale, error. |

**Open source: OSS**

| ID | Requirement |
|---|---|
| OSS-01 | A tracker summary: total qualifying, open, merged and closed-unmerged PRs, repos, orgs, recent activity, last fetched. (§7.1) |
| OSS-02 | A detail view: PR list with state, repo and org links, title, number, URL, dates, counts per org and repo, history. |
| OSS-03 | An Open Source leaderboard with metric selector and filters. A documented default metric. Cohort scope. (§7.2) |
| OSS-04 | Official GitHub API with caching and background refresh. No student passwords or PATs. A least-privilege server token. (§7.3) |
| OSS-05 | A configurable definition of a qualifying PR (bots, duplicates, forks, self-owned). Inspectable by HQ. |
| OSS-06 | Public-data limitations are labelled honestly. Missing data is never shown as zero. |

**Opportunities: OPP**

| ID | Requirement |
|---|---|
| OPP-01 | Members-only portal with tabs for Hackathons, Fellowships, Internships, Jobs and Other. (§8.1) |
| OPP-02 | A common schema plus category-specific fields (full list in §9.6). (§8.2) |
| OPP-03 | Filters: category, campus and year, deadline and closing soon, age, gender eligibility, paid status and compensation, location and mode, skills, branch and qualification, organiser, keyword. (§8.3) |
| OPP-04 | Eligibility is listing metadata. The system does not infer sensitive attributes of students. |
| OPP-05 | Campus admins manage their own campus listings. HQ can manage any listing and publish to several campuses or all. (§8.4) |
| OPP-06 | Compliant automated import with attribution, deduplication, last-checked time, expiry and correction. Manual entry as fallback. Auditable. |

**Academics and readiness: ACAD / RDY**

| ID | Requirement |
|---|---|
| ACAD-01 | Super Admin only: 10th and 12th percentages, semester SGPA, CGPA, MST, UT, attendance and active backlogs. A batch-wise grid, bulk import with preview, and an audit of old and new values. (§10.2, §13.4) |
| ACAD-02 | Campus-admin APIs cannot call academic mutations, even if the UI is bypassed. |
| RDY-01 | Seven areas with default weights: 15 / 20 / 20 / 15 / 10 / 10 / 10, configurable, and required to total 100. (§10.1) |
| RDY-02 | Test maxima and score destinations as specified. The latest valid attempt counts. Saving the same student, test and date again updates that entry. History is kept. (§10.2) |
| RDY-03 | Only verified inputs count. A missing input scores zero and is called out. Areas are rounded to 1 decimal, and the total is their sum. Formulas live in one place. (§10.3) |
| RDY-04 | Categories: Ready at 70 or above, Almost from 50 to 69.9, Needs Work below 50. Configurable. (§10.4) |
| RDY-05 | Batch, campus and MSOT ranks. A student sees only their cohort rank and cohort size. A dashboard with breakdown, cohort average, top-3 improvement areas with next steps, work summary, and test coverage. (§10.5) |
| RDY-06 | Labelled quarterly snapshots (e.g. `2026-Q4`) storing totals, areas, category, ranks and config version. Students see their change. HQ can browse and export. (§10.6) |

**Dashboards and consoles: DASH / CA / HQ**

| ID | Requirement |
|---|---|
| DASH-01 | Student portal sections: Overview, Programming, Open Source, Opportunities, My Profile, My Work, Practice link, Events and Clubs. (§11) |
| CA-01 | Campus overview metrics. (§12.1) |
| CA-02 | Student management: table, filters, add, CSV import with dry run, deactivate, detail tabs. (§12.2) |
| CA-03 | Verification queue: oldest first, filters, verify, rate or reject with reason, reviewer record, impact preview. (§12.3) |
| CA-04 | Campus opportunities, events and clubs, with creator and updater shown. (§12.4) |
| CA-05 | An admin team view. No self-promotion. (§12.5) |
| HQ-01 | Cross-campus overview and comparison with filters. No leaking of private individual data in summaries. (§13.1) |
| HQ-02 | Campus, session, batch and section management without code changes. (§13.2) |
| HQ-03 | Admin management: assign to exactly one campus; removing the role keeps the student profile; no conflicting assignments; audited. (§13.3) |
| HQ-04 | Academic mark entry (= ACAD-01). (§13.4) |
| HQ-05 | Global controls: scoring, thresholds, privacy, domains, content, snapshots, home cards, exports. (§13.5) |

**Imports, exports and reporting: EXP / IMP / RPT**

| ID | Requirement |
|---|---|
| EXP-01 | CSV and PDF export from **every** filterable admin list, covering the full result set for the current filters. The PDF includes the filter context and date. Escaping is safe. (§14.1) |
| EXP-02 | Exports obey the same campus scope and field privacy as the UI. Sensitive exports are audited. |
| IMP-01 | Student CSV contract: `roll_no` and `name` required; email and year required for new students; optional columns as listed. Match on roll number within the campus. Reject a roll number that belongs to another campus. An empty cell means no change. Dry run, then confirm. Import report. (§14.2) |
| IMP-02 | A separate academic bulk import, for Super Admin only. |
| RPT-01 | The reports listed in MP §19, with role-appropriate visibility. |

**Privacy, integrations and cross-cutting: PRIV / INT / SEC / REL / UX**

| ID | Requirement |
|---|---|
| PRIV-01 | No student data for anonymous visitors, search engines or anyone guessing URLs or IDs. (§2.1, §15) |
| PRIV-02 | Field-level visibility: self, other students, campus admins, Super Admin. HQ-configurable, but anonymous exposure is never possible. |
| PRIV-03 | Private fields never reach the browser. |
| PRIV-04 | Private reviewer notes are never shown to students. |
| PRIV-05 | Email, phone, resume and academic data are hidden from other students by default. |
| PRIV-06 | No binary file storage. URLs are validated. SSRF defences wherever the server fetches. |
| PRIV-07 | Policies for retention, deactivation, deletion and archiving. |
| INT-01 | Each platform's integration is researched and documented. One adapter per platform. Fetch cadence, caching, rate limits, retries, sync state and manual fallback with provenance. Distinguish zero, not available, not linked, private, failed and stale. No scraping behind login, no bypassing anti-bot measures, no asking for third-party passwords. (§16) |
| SEC-01 | Server-side authentication and authorization on everything. Tenant isolation. (§18) |
| SEC-02 | Rate limits (login, activation, sync, code execution). |
| SEC-03 | CSRF, XSS, injection and command-injection protections. Secrets kept out of git. Least-privilege tokens. |
| SEC-04 | Audit of changes to roles, academics, scores, privacy, verification and exports. |
| REL-01 | Pagination, caching, background jobs, no duplicate jobs, backups and restore, migrations, no ephemeral storage for writable data. |
| UX-01 | Responsive from 390 px. Loading, empty, error, stale and permission-denied states. Keyboard-accessible. Labels and status not shown by colour alone. Dark and light themes. |

---

## 4. Personas, roles, permission matrix and data-scope rules

### 4.1 Personas

| Persona | Description | Main needs |
|---|---|---|
| **Visitor** | A prospective student, a student elsewhere, a job seeker | Practise for free with no friction |
| **Student** (verified, profile complete) | An MSOT student in Year 1–4 | See their readiness, improve it, compare with their cohort, find opportunities, show their work |
| **Student, incomplete** | Activated but missing required links | A guided onboarding; practice still available |
| **Student officer** (President or VP) | A student who also holds campus-admin rights | Run campus operations while keeping their own student profile |
| **Campus staff admin** (Campus Manager, Faculty Coordinator) | A staff account without a student record | Campus oversight, verification and reporting |
| **Super Admin** (Mirai HQ) | Professors, authorities, central administrators | Global oversight, academic records, configuration, assigning admins |
| **Content editor** (optional, **[Recommended]**) | A member of the HQ content team | Manage practice content only, with **no** access to student data. Off by default; granted by Super Admin. |

### 4.2 Role model

**[Recommended]** Roles are *additive grants* on a user account, stored in `role_assignment`:

| Grant | Scope | Notes |
|---|---|---|
| `student` (implicit) | Own record; reads within campus and cohort | Comes from an active `student` row linked to the user. It is not a `role_assignment`. |
| `campus_admin` | Exactly one `campus_id` | Has a `title`: `campus_manager`, `faculty_coordinator`, `president`, `vice_president` or `other`. A partial unique index enforces at most one active campus-admin grant per user. |
| `super_admin` | Global (`campus_id` is NULL) | MFA is mandatory. |
| `content_editor` | Global, content tables only | Optional. |

A user's **effective capabilities** are the union of their grants. A President therefore holds both the implicit `student` capability and `campus_admin(campus=X)`. When Super Admin revokes the grant, the student capability is untouched (HQ-03).

### 4.3 Permission matrix (by module and action)

Legend for actions:
- **R** read
- **C** create
- **U** update
- **D** delete or archive
- **X** export
- **V** verify or reject
- **F** configure
- **Run** execute code
- **own** means the user's own records only

Legend for scope:
- **C★** means the campus admin's assigned campus only
- **coh** means the student's own campus and batch cohort
- **all** means every campus

"–" means no access.

| Module / resource | Anonymous | Student, incomplete | Student (verified) | Campus admin | Super Admin |
|---|---|---|---|---|---|
| Landing, help, legal | R | R | R | R | R, U (home cards) |
| Practice topics, questions, diagrams | R | R | R (+ own progress) | R | R C U D publish (or content editor) |
| Online IDE | Run (strict limits) | Run | Run (higher limits) | Run | Run, F limits |
| Mock tests (public) | Take; see result in session | Take | Take; own history | Take | C U D papers, F |
| Contests (public) | Join with display name | Join | Join; opt-in real name | Join | C U D, moderate |
| Onboarding and own profile | – | R U own | R U own (student fields) | R U own (if also a student) | – |
| Directory and profiles (member fields) | – | – | R, permitted fields (all campuses or own campus per OQ-04) | R C★ (admin-visible fields) | R all |
| Roster fields (name, roll, email, batch, section, status) | – | R own | R own | C U D (deactivate) C★; no campus transfer | C U D all; transfer |
| Platform handles | – | C U own | C U own | U (correction) C★ | U all |
| Manual platform stats | – | C own | C own (pending) | V C★ | V all |
| Programming leaderboards | – | – | R coh | R C★ | R all |
| Open Source Tracker | – | – | R coh (others' summaries); full detail own | R C★; disqualify a PR C★ (reason required) | R all; F OSS policy |
| Work items (projects, achievements, certificates, hackathons, OSS evidence) | – | C U D own (pending or rejected) | C U D own (pending or rejected); request correction (verified); R others' **verified** items | R C★; V and rate C★ (**never their own items**) | R V all |
| Private review notes | – | – | – | R C C★ | R C all |
| Opportunities | – | – | R (targeted to own campus or all); bookmark | R (own and global); C U D own-campus listings | C U D all; target several or all; F sources; review imports |
| Events and clubs | – | – | R; join a club | C U D C★ | C U D all |
| Academic records | – | – | R own (OQ-11: on by default) | R summary C★, tiered by title (§4.5); **no C U D** | C U D all; import; X |
| Readiness assessment scores | – | – | R own | R C★; C U C★ (default on, OQ-21) | C U D all |
| Readiness score and ranks | – | – | R own score; cohort rank and size | R C★ (all students, batch and campus ranks) | R all incl. MSOT rank |
| Readiness configuration | – | – | – | R (read-only view of weights) | F (versioned) |
| Quarterly snapshots | – | – | R own deltas | R C★ | C R X all |
| Admin team | – | – | – | R C★ | C U D (assign, revoke) |
| Campuses, sessions, batches, sections | – | – | R (own campus label) | R C★ | C U D |
| Global settings (domains, privacy, integrations, thresholds) | – | – | – | – | F |
| Student CSV import | – | – | – | C★ (non-academic columns only) | all |
| Academic CSV import | – | – | – | – | all |
| Exports (CSV/PDF) | – | – | Own-data export ("download my data") | X C★ lists | X all |
| Audit log | – | – | – | R C★ (campus actions) | R all |
| Integration health and resync | – | – | Trigger own resync (rate-limited) | R C★; resync a student C★ | R all; F schedules |
| Sessions | – | Revoke own | Revoke own | Revoke own | Revoke own; force sign-out of any user |

### 4.4 Layers of the access decision

Every request is evaluated in this order. Any layer can deny.

1. **Authentication.** Is there a valid session? For member routes, the linked student must be `active` and the email verified.
2. **Profile gate.** Member modules require `profile_complete = true`. Practice, onboarding, settings and the admin consoles do not.
3. **Role permission.** Does any grant allow this action on this resource type (§4.3)?
4. **Tenant (campus) scope.** The resource's `campus_id` must equal the campus of the grant. For Super Admin, any campus. For students, their own campus, or all campuses where HQ settings allow cross-campus reads.
5. **Ownership scope.** For student mutations, `resource.student_id = viewer.studentId`.
6. **Cohort scope.** For a student's leaderboard reads, `batch_id = viewer.batchId`.
7. **Field-level privacy.** The response is built from the field allowlist for the viewer's audience (§4.5).
8. **Administrative exceptions.**
   - Academic mutations: Super Admin only.
   - Role management: Super Admin only.
   - Campus CRUD: Super Admin only.
   - Global configuration: Super Admin only.
   - Nobody can verify their own work.
   - A campus admin cannot change their own grants.

### 4.5 Field visibility defaults

Every field is registered in the code with a hard **maximum audience**. HQ settings can narrow the audience but never widen it past the maximum. No field's maximum ever includes `anonymous`.

| Field | Self | Other verified students | Campus admin, staff title | Campus admin, student title (Pres./VP) | Super Admin | Hard maximum |
|---|---|---|---|---|---|---|
| Full name, campus, batch and year, track | ✓ | ✓ | ✓ | ✓ | ✓ | members |
| Roll number | ✓ | – | ✓ | ✓ | ✓ | campus admin |
| Official email | ✓ | – | ✓ | ✓ | ✓ | campus admin |
| Phone | ✓ | – | ✓ | – (default) | ✓ | campus admin |
| Bio, skills, interests | ✓ | ✓ | ✓ | ✓ | ✓ | members |
| GitHub, LinkedIn, coding and portfolio links | ✓ | ✓ | ✓ | ✓ | ✓ | members |
| Resume URL | ✓ | – (the student may opt in to "members") | ✓ | ✓ | ✓ | members |
| Platform stats and OSS summary | ✓ | ✓ | ✓ | ✓ | ✓ | members |
| Verified projects, achievements and certificates | ✓ | ✓ | ✓ | ✓ | ✓ | members |
| Pending or rejected items, student-visible reason | ✓ | – | ✓ | ✓ | ✓ | campus admin |
| Mentor rating | ✓ | – | ✓ | ✓ | ✓ | campus admin |
| Private reviewer notes | – | – | ✓ | ✓ | ✓ | campus admin |
| Readiness score, category and ranks | ✓ (cohort rank) | – | ✓ | ✓ | ✓ | campus admin |
| Academic summary (CGPA, backlog count, attendance %) | ✓ | – | ✓ | – (default) | ✓ | campus admin |
| Academic detail (SGPA per semester, MST/UT, 10th and 12th) | ✓ | – | – (default) | – | ✓ | Super Admin |
| Activation and account status | ✓ | – | ✓ | ✓ | ✓ | campus admin |
| Readiness area score "Academics" (a derived number) | ✓ | – | ✓ | ✓ | ✓ | campus admin |

### 4.6 Data-scope rules (normative)

- **DS-1:** A campus admin's scope is taken **only** from their active `role_assignment.campus_id`. Any `campusId` found in a URL, query string or request body is ignored for scoping. If it differs from the assigned campus, the request gets a **404** for reads by ID (to avoid confirming that the record exists) or a **403** for list filters and mutations, and the event is audited as `authz.denied`.
- **DS-2:** A record created by a campus admin always gets the admin's campus. The client cannot supply it.
- **DS-3:** Students: directory reads go to `campus_id = own` unless `settings.directory.crossCampus = true`. Leaderboard reads always go to `batch_id = own batch` unless HQ enables `leaderboard.studentScope = campus | all` (default `cohort`).
- **DS-4:** Deactivated, graduated and transferred-out students drop out of active directories, rankings and aggregates. Their history stays (snapshots, audit).
- **DS-5:** Super Admin's "campus selector" is only a filter. It is not a change of permissions.
- **DS-6:** A content editor's scope is limited to the content tables. Any student table is denied.

---

## 5. Information architecture and route map

### 5.1 Principles

- **Prefix-based zones:**
  - `/` covers public pages and Interview Practice.
  - `/app` is the member portal.
  - `/admin` is the campus admin console.
  - `/hq` is the Super Admin console.
  - `/api` holds machine endpoints.

  Fixed prefixes make the coarse gating in `proxy.ts`, `robots.txt`, cache headers and noindex rules simple and hard to get wrong. The proxy only redirects. Real enforcement is in the DAL (§10.3).
- The `/app`, `/admin`, `/hq` and `/api` zones send `X-Robots-Tag: noindex, nofollow` and `Cache-Control: private, no-store`, and `robots.txt` disallows them.
- Public practice pages are statically generated or cached, and revalidated when content is published (§18.1).
- **Profile modal plus shareable route:** `/app/students/[handle]` is a full page. When it is opened from a list, a Next.js *intercepting route* `(.)students/[handle]` shows it as a modal, and the URL stays shareable. Both versions go through the same authorization.

### 5.2 Public zone (no login)

| Route | Purpose | Requirements |
|---|---|---|
| `/` | Landing page: value proposition, entry to Practice, sign-in for students, campus overview with no student data | PUB-02 |
| `/campuses/[slug]` | Public campus page: name, description, location. **No student data.** | CAMP-01, PRIV-01 |
| `/practice` | Practice hub: categories, popular topics, roadmaps, search | IP-01 |
| `/practice/[category]` | Category page (e.g. `dsa`, `cs-fundamentals`, `web`, `system-design`, `aptitude`, `languages/[lang]`) | IP-01 |
| `/practice/[category]/[topic]` | Topic page: explanation, diagrams, questions | IP-02 |
| `/practice/questions` | Question bank with filters | IP-03 |
| `/practice/questions/[slug]` | Question page (MCQ, short answer or coding, with an embedded editor) | IP-03, IP-04 |
| `/practice/roadmaps` and `/practice/roadmaps/[track]` | Role roadmaps: frontend, backend, full-stack, SWE, AI/ML | IP-01 |
| `/learn` and `/learn/diagrams/[slug]` | Resources and the diagram library | IP-08 |
| `/ide` and `/ide/[language]` | Standalone online IDE. The per-language pages (`python`, `cpp`, `java`, `c`, `javascript`) come from the "Online IDE ▾" dropdown and are SEO-friendly. | IP-05, IP-06 |
| `/mock-tests` and `/mock-tests?category=` | Test catalogue (practice and timed). Categories come from the "Free Mock Tests ▾" dropdown: DSA, Aptitude, CS Fundamentals, System Design, Full-length. | IP-07 |
| `/mock-tests/[slug]` | Test intro: rules, duration, start | IP-07 |
| `/mock-tests/attempt/[attemptId]` | Attempt runner. Access is by attempt token. | IP-07 |
| `/mock-tests/result/[attemptId]` | Result analysis. Visible only to the token holder or the owner. | IP-07 |
| `/contests` · `/contests/[slug]` · `/contests/[slug]/[problem]` · `/contests/[slug]/leaderboard` | Contest list, arena, problems and leaderboard | IP-09 |
| `/events` · `/events/[slug]` | **Public** events only (`visibility = public`): webinars, open contests and programmes. Shows date, time, speaker (with consent) and an external registration link. No student data. (CR-16) | CR-10, CR-16 |
| `/about` · `/help` · `/privacy` · `/terms` | Static pages | PUB-02, PRIV-07 |
| `/login` · `/activate` · `/activate/verify?token=` · `/forgot-password` · `/reset-password?token=` · `/staff/accept?token=` | Authentication | AUTH-* |

### 5.3 Member zone `/app` (verified students)

| Route | Purpose | Requirements |
|---|---|---|
| `/app/onboarding` | Required-profile wizard. Allowed while the profile is incomplete. | PROF-01–04 |
| `/app` | Overview: readiness, cohort rank, recommendations, breakdown, completion, activity | DASH-01, RDY-05 |
| `/app/programming` → `/app/programming/leetcode` (default), `/codeforces`, `/codechef` | Leaderboards and platform stats | CP-* |
| `/app/open-source` | OSS leaderboard and own summary | OSS-* |
| `/app/open-source/[handle]` | PR detail for a student (permitted) | OSS-02 |
| `/app/opportunities` · `/app/opportunities/[category]` · `/app/opportunities/item/[id]` · `/app/opportunities/saved` | Opportunity portal | OPP-* |
| `/app/students` | Directory (search, filters) | PROF-06 |
| `/app/students/[handle]` (+ intercepted modal) | Student profile | PROF-06 |
| `/app/me/profile` | Edit profile and links; preview as other students see it | PROF-* |
| `/app/me/work` · `/app/me/work/new?kind=` · `/app/me/work/[id]` | My Work: submissions, statuses, reasons, edit and resubmit, correction requests | WORK-* |
| `/app/me/readiness` | Detailed breakdown, test coverage, snapshot history | RDY-05, RDY-06 |
| `/app/me/settings` | Sessions and revocation, field-sharing opt-ins, password, data export | AUTH-05, PRIV-02 |
| `/app/practice` | Signed-in practice progress (optional extra) | IP-07 |
| `/app/events` · `/app/clubs` · `/app/clubs/[slug]` | Campus events and clubs | DASH-01 |

### 5.4 Campus admin zone `/admin` (scope fixed to the assigned campus)

| Route | Screens and operations | Requirements |
|---|---|---|
| `/admin` | Campus overview (§11.11) | CA-01 |
| `/admin/students` | Table, filters, export | CA-02 |
| `/admin/students/new` | Add a student | CA-02 |
| `/admin/students/import` · `/admin/imports/[jobId]` | CSV dry run → preview → confirm → report | IMP-01 |
| `/admin/students/[id]` | Tabs: Profile, Coding, Open Source, Work, Achievements, Certificates, Readiness, Academic summary (read-only, tiered), Notes, Activity | CA-02 |
| `/admin/verification` | Queue (oldest first) with filters and an impact preview | CA-03 |
| `/admin/rankings/[platform]` · `/admin/open-source` | Campus leaderboards with batch filters and export | CP-07, OSS-03 |
| `/admin/readiness` | Campus readiness distribution, batch split, students needing follow-up | RDY-05 |
| `/admin/assessments` | Enter readiness test scores (if OQ-21 allows) | RDY-02 |
| `/admin/opportunities` · `/new` · `/[id]` | Campus listings CRUD | CA-04 |
| `/admin/events` · `/admin/clubs` | CRUD for campus events and clubs | CA-04 |
| `/admin/team` | Campus admin team (read-only) | CA-05 |
| `/admin/activity` | Campus audit feed | SEC-04 |
| `/admin/exports` | Recent exports and downloads | EXP-* |

### 5.5 HQ zone `/hq` (Super Admin; campus selector including "All campuses")

| Route | Screens and operations | Requirements |
|---|---|---|
| `/hq` | Cross-campus overview and comparisons | HQ-01 |
| `/hq/campuses` · `/hq/campuses/[slug]` | Campus CRUD and archive. Sessions, batches, sections, the batch↔year map. | HQ-02 |
| `/hq/admins` | Assign, change title, revoke. Staff invites. | HQ-03 |
| `/hq/students` (+ `[id]`) | Every student across campuses; transfers; import | HQ-* |
| `/hq/academics` · `/hq/academics/import` | Batch-wise marks grid; bulk import; audit | ACAD-01 |
| `/hq/assessments` | Readiness test types and scores across campuses | RDY-02 |
| `/hq/readiness/config` · `/hq/readiness/snapshots` | Versioned scoring configuration; snapshots | RDY-01, RDY-06 |
| `/hq/opportunities` · `/hq/opportunities/sources` · `/hq/opportunities/review` | Global listings; source adapters; import review queue | OPP-05, OPP-06 |
| `/hq/content/*` (topics, questions, tests, diagrams, contests, roadmaps) | Practice CMS | IP-10 |
| `/hq/settings` (domains, privacy and visibility, OSS policy, integrations, rate limits, home cards) | Global controls | HQ-05 |
| `/hq/reports` | Reports (§11.13) | RPT-01 |
| `/hq/audit` · `/hq/jobs` | Audit log; job and integration health | SEC-04, INT-01 |

### 5.6 API zone `/api`

Most mutations are **Server Actions**, each wrapped by `action(policy, schema, handler)` (§10.3). Route handlers exist only where an HTTP endpoint is required:

| Endpoint | Purpose |
|---|---|
| `/api/auth/*` | Better Auth handler: sign-in, sign-out, sessions, reset. The custom activation endpoints live here too. |
| `GET /api/v1/exports/[list].csv?{filters}` · `POST /api/v1/exports/[list]/pdf` | Streaming CSV; queued PDF (§14.2) |
| `GET /api/v1/exports/download/[exportId]` | Download a finished PDF (owner only, 24 h expiry) |
| `POST /api/v1/runner/run` · `POST /api/v1/runner/submit` · `GET /api/v1/runner/result/[token]` | Gateway to the code runner (§11.15) |
| `POST /api/v1/tests/attempts` · `PATCH /api/v1/tests/attempts/[id]` · `POST …/submit` | Mock-test attempt lifecycle |
| `POST /api/v1/contests/[slug]/join` · `POST …/submissions` | Contest participation |
| `GET /api/v1/me/practice-summary` | Personal widgets (progress, cohort practice leaderboard) on cached public pages. `Cache-Control: private, no-store`. Returns 401 when anonymous, and the widget then falls back to `localStorage`. |
| `GET /api/health` · `GET /api/ready` | Health checks |

### 5.7 Legacy route redirects

| Legacy route | New route |
|---|---|
| `/[campus]` | `/campuses/[slug]` (public info only) |
| `/[campus]/leaderboard/[platform]` and `/leaderboard` | `/app/programming/[platform]` (login required) |
| `/[campus]/clubs/[club_slug]` | `/app/clubs/[slug]` |
| `/opportunities` · `/hackathons` | `/app/opportunities` · `/app/opportunities/hackathons` |
| `/profile/[username]` | `/app/students/[handle]` |
| `/communities` | `/practice/roadmaps` (roadmap content becomes public; the names of student leads move into the member area) |
| `/register` | `/activate` |
| `/blogs*` | Kept per OQ-19, otherwise `410` |
| `/admin/*` | Split into `/admin/*` (campus) and `/hq/*` (HQ) |

---

## 6. User flows

### 6.1 Visitor (anonymous)

1. The visitor lands on `/` and goes to **Practice**, **Mock Tests**, **IDE** or **Contests**. Nothing asks them to log in.
2. **Practice:** they choose a topic, read it, view a diagram and answer questions. MCQ answers are checked on the server, so the answer key never ships to the browser. Progress is stored in `localStorage` only.
3. **Mock test:** they press Start. The server creates an `attempt` and returns an opaque attempt token in an HttpOnly cookie scoped to `/mock-tests`, plus the attempt ID. The timer is authoritative on the server. Answers autosave. On submit, the result page shows the analysis. The result can be viewed while the token cookie lasts (default 7 days), and anonymous attempts are purged after 30 days (OQ-10).
4. **IDE:** they write code and press Run. In Phase 5a, code runs in the browser. In Phase 5b, it goes through the runner gateway, with rate limits and a Turnstile challenge once anonymous thresholds are exceeded.
5. **Contest:** they press Join and pick a display name (moderated, unique within the contest). A participant token goes into a cookie. They submit solutions and see the public leaderboard, which shows display names only.
6. If the visitor requests any `/app`, `/admin` or `/hq` URL, they are redirected to `/login?next=…`. Data APIs return **401** and include no data.

### 6.2 Student activation (recommended policy, OQ-02)

```mermaid
sequenceDiagram
  participant S as Student
  participant W as Web (Next.js)
  participant DB as Postgres
  participant M as Email provider
  S->>W: /activate: enters official email
  W->>W: domain ∈ allowed_email_domain? (exact match, case-insensitive)
  W->>DB: find roster student by email (status=invited, not activated)
  W-->>S: Always: "If you're eligible, we've emailed a link" (no enumeration)
  W->>M: (only if eligible) single-use link, token hash stored, 30-min expiry
  S->>W: opens link → /activate/verify?token=
  W->>DB: token valid & unused?
  S->>W: enters roll number + new password (+ confirm)
  W->>DB: roll_no matches roster (constant-time compare, max 5 tries → token burned)
  W->>DB: create user + credential, link student.user_id, email_verified=true, audit
  W-->>S: session cookie → redirect /app/onboarding
```

Rules:
- Domain matching is exact, against the allowlist. Subdomains are allowed only when a domain is explicitly listed as `*.domain`.
- Each allowed domain can carry an optional *campus hint*, used for analytics only. Eligibility is decided by the roster.
- The roster email must equal the email being activated.
- A Mirai-domain email with no roster record cannot activate. The response is still the generic one. An admin can add the student, after which activation works.
- Rate limits: 5 activation requests per email per hour and 20 per IP per hour; 5 roll-number attempts per token.
- **Alternative (OQ-02c):** if Mirai runs Google Workspace or Microsoft 365 on its domain(s), offer "Sign in with Google/Microsoft" restricted by the hosted-domain claim, in addition to the roster match. This removes passwords for students. It is decided in Phase 0.

### 6.3 Profile completion (onboarding gate)

1. `/app/onboarding` shows the roster fields read-only (name, email, campus, batch, section, roll number).
2. **Step 1, required links:** GitHub, LinkedIn, Resume URL and LeetCode. Each field accepts either a URL or a handle and is normalised on the fly (§11.2). GitHub has a "Verify with GitHub" button that runs OAuth with no scopes and proves ownership of the account (§12.2.1).
3. **Step 2, optional:** Codeforces, CodeChef, GFG, HackerRank, portfolio, bio, skills, track and phone. This step can be skipped.
4. **Step 3:** a preview of "how other students see you" and the sharing opt-ins (for example, the resume shared with members).
5. Saving sets `profile_completed_at` and enqueues the first platform sync, then redirects to `/app`.
6. Until the profile is complete, member DAL calls return `PROFILE_INCOMPLETE`, and the UI redirects to onboarding. Practice is never affected.

### 6.4 Main student workflows

| Workflow | Steps |
|---|---|
| Check readiness | `/app` → score card → "How to gain marks" (top 3) → a deep link to the action (take a test, submit a project, link Codeforces) |
| Submit a project | `/app/me/work/new?kind=project` → form (live URL required) → **Submit for review** → status `pending` → notification when decided → if rejected, see the reason, edit, and it returns to `pending` |
| Request a correction | Verified item → "Request correction" → a draft copy is created → admin reviews → the verified version is replaced on approval |
| Self-report CodeChef or GFG stats | Profile → platform → "Update stats" → enter numbers → `manual_pending` → admin verifies by visiting the linked profile → `manual_verified` |
| Browse the leaderboard | `/app/programming` (LeetCode tab) → cohort scope badge "Ghaziabad · 2025–2029" → sort or filter → click a row → profile modal |
| Find opportunities | `/app/opportunities` → tab → filters → item → "Apply" (external link with `rel=noopener noreferrer`) → optional bookmark |
| Manage sessions | `/app/me/settings` → list of sessions (device, last seen) → revoke one or all |

### 6.5 Campus admin workflows

| Workflow | Steps |
|---|---|
| Onboard a batch | `/admin/students/import` → upload CSV → dry-run preview (creates, updates, rejections with row reasons) → **Confirm** → report → the roster now has `invited` students → optionally send activation emails in bulk |
| Verify work | `/admin/verification` (oldest first) → open item → open proof links in a new tab → check the live link (checkbox "live link works") → set mentor rating (projects) and real-users flag → see the readiness impact preview (e.g. "+2.1 Projects & GitHub") → Verify, or Reject with a student-visible reason and an optional private note |
| Deactivate a student | Student detail → Deactivate (reason) → removed from active rankings and directories; history kept; audited |
| Post an opportunity | `/admin/opportunities/new` → form (campus fixed to own campus) → Publish → visible to own-campus students |
| Follow up | `/admin` → "Students needing follow-up" → filter (no LeetCode, missing mock tests, stale data) → export CSV |

### 6.6 Super Admin workflows

| Workflow | Steps |
|---|---|
| Add a campus | `/hq/campuses` → New → name, slug, location, status, domain hints → add a session, batches (start and end year), sections, and the year map → Save. No deployment needed. |
| Assign a President | `/hq/admins` → Assign → choose a campus → search that campus's students → title `president` → confirm (re-authentication required) → audited. To revoke: Revoke → the student account stays. |
| Enter marks | `/hq/academics` → campus, batch, semester → grid (keyboard navigation, inline validation) → Save (diffs shown) → audit trail. Or bulk import → preview → confirm. |
| Change scoring | `/hq/readiness/config` → Duplicate active version → edit weights (a running total must equal 100) and rules → preview the impact on a sample → Activate → full recompute job |
| Quarterly snapshot | `/hq/readiness/snapshots` → New → label `2026-Q4` → the job recomputes and freezes the rows → browse, compare, export |
| Review imported opportunities | `/hq/opportunities/review` → candidates from adapters → dedupe hints → edit eligibility → approve (target campuses) or reject |

### 6.7 Opportunity ingestion (system flow)

```mermaid
flowchart LR
  A[Scheduled job per source<br/>pg-boss cron] --> B[Adapter fetch<br/>official API/RSS only]
  B --> C[Normalise to OpportunityCandidate]
  C --> D{Dedup<br/>source_external_id / dedupe_key / trigram}
  D -- exact dup --> E[Update last_checked_at]
  D -- possible dup --> F[Review queue: flagged]
  D -- new --> F
  F --> G[HQ edits eligibility + targets] --> H[Publish Opportunity]
  H --> I[Lifecycle job: closing_soon / closed / auto-archive]
```

Trusted sources can be set to `auto_publish = true`. The default is review first.

### 6.8 Interview Practice content flow

The flow is: Content editor → draft → (optional peer review) → publish → `revalidateTag('practice:<slug>')` → the public page updates.

Every version is kept (`content_version`), so content can be rolled back.

---

## 7. Recommended technology stack

### 7.1 Forces that shape the choice

- **Scale:** a few hundred students now, a few thousand later, plus a public practice audience of unknown size. A single region (India) suits the workload. Nothing here justifies microservices.
- **Correctness and privacy matter more than raw throughput.** The data is relational: campus → batch → student → work → review → score → snapshot. It needs transactions, unique constraints and auditing.
- **Background work:**
  - API syncs on a schedule.
  - Readiness recomputes.
  - Opportunity imports.
  - Snapshots.
  - PDF exports.

  This needs a long-running worker. Serverless timeouts alone are not enough.
- **Untrusted code execution** must stay outside the app host.
- **Team:** TypeScript with Next.js already in use (legacy), and a small team, so operations must stay simple.

### 7.2 Choices

| Concern | **Recommendation** | Alternatives considered | Why |
|---|---|---|---|
| Language | **TypeScript** (strict) | — | One language for UI, API, worker and scoring engine. Types are shared. |
| Package manager | **pnpm** workspaces | npm, yarn | Required by the master prompt. Fast, strict dependency isolation. |
| Repo shape | **Modular monolith** in a pnpm workspace (`apps/web`, `apps/worker`, `packages/*`) | Separate services; a single package | Clear boundaries (db, core, integrations) without the cost of running separate services |
| Web framework | **Next.js 16** (App Router, React Server Components, Server Actions) | Keep Express + SPA; React Router 7; SvelteKit; NestJS + SPA | Already in use. RSC lets the server filter private fields before anything reaches the browser. Public practice pages can be static or cached for SEO. Next 16 adds `proxy.ts` (replacing `middleware.ts`) and Cache Components (`use cache`). **[Constraint]** Read the bundled Next 16 docs before coding. |
| Database | **PostgreSQL 16+** (managed, with point-in-time recovery) | MongoDB (legacy); SQLite/libSQL; local JSON | Relational integrity, partial unique indexes (one active batch, one active admin grant), transactions for imports and snapshots, `pg_trgm` and full-text search for directory and opportunity search, window functions for ranks. The same database also hosts the job queue. |
| ORM and migrations | **Drizzle ORM + drizzle-kit** (SQL migrations checked into the repo) | Prisma 7; Kysely | SQL-first, explicit, typed. Partial indexes, check constraints and Postgres extensions are easy. Migrations are reviewable SQL. Prisma is a reasonable alternative if the team prefers it. |
| Auth | **Better Auth** (email and password, email verification, DB sessions, rate limiting, two-factor TOTP), plus **custom roster-activation endpoints** | Auth.js (now maintained by the Better Auth team); Clerk (hosted); custom | Self-hosted, keeps user data in our own Postgres, supports HttpOnly cookie sessions and MFA. Auth.js is now under Better Auth stewardship, so starting new work on Better Auth is the forward path. Clerk adds per-user cost and third-party data residency. |
| Validation | **Zod** schemas in `packages/core`, shared by forms, actions, imports and exports | Valibot, Yup | One schema per input, used on both client and server |
| Background jobs | **pg-boss** (Postgres-backed queue with cron schedules, retries, singleton keys) in `apps/worker` | Inngest (hosted); Trigger.dev; BullMQ + Redis; Vercel Cron | No extra infrastructure, because it uses the database we already have. Exactly-once style "singleton" jobs prevent duplicate syncs. Easily handles hundreds of jobs per hour. |
| Email | **Provider-agnostic** mailer (SMTP via Nodemailer, or Resend/SES adapter) | — | Provider is a config item (OQ-22). Sending domain needs SPF, DKIM and DMARC for deliverability into institutional inboxes. |
| UI | **Tailwind CSS v4** (keep the legacy tokens) + **Radix UI primitives** (dialogs, menus, tabs; accessible) + **TanStack Table** (server-side pagination, sorting, filters) + **Recharts** (charts) | MUI; Chakra | Accessible primitives without imposing a visual style. Fits the existing styling. |
| Code editor | **CodeMirror 6** | Monaco | Lighter, works on mobile, good accessibility, multi-language support |
| Diagrams | **Mermaid** (text source, rendered to SVG) + hand-built **interactive React components** for key DSA visualisations | Static images | No binary uploads. Diagrams can be versioned and diffed, and rendered accessibly. |
| Markdown | **remark/rehype + rehype-sanitize** (+ KaTeX optional, + Shiki for code) | MDX at runtime | Safe rendering of content written in the CMS |
| PDF | **@react-pdf/renderer** in the worker | Puppeteer/Playwright | No headless browser on the server. Deterministic, paginated layouts. |
| CSV | **csv-parse / csv-stringify** (streaming) | Papaparse | Streaming for large exports. Strict parsing for imports. |
| Code runner | **Phase 5a: in-browser** (Web Worker for JS/TS; **Pyodide** for Python). **Phase 5b: self-hosted Judge0 CE ≥ 1.13.1** on an isolated VM, behind our gateway. | Piston (self-hosted); hosted Judge0 (paid); Firecracker/gVisor-based custom; e2b | See §11.15 and §12.7 |
| Bot protection | **Cloudflare Turnstile** for anonymous runner, contest and activation thresholds | reCAPTCHA | Privacy-friendly; free tier |
| Testing | **Vitest** (unit and integration against real Postgres in Docker), **Playwright** (E2E, mobile viewport), **@axe-core/playwright** (accessibility), **k6** (light load tests) | Jest, Cypress | Fast, TypeScript-native, standard tools |
| Observability | **pino** structured logs + **Sentry** (errors and traces) + uptime checks + a `/hq/jobs` dashboard | OpenTelemetry stack | Low operational effort |
| Hosting | **[Recommended default]** A container host in or near India for `web` and `worker` (Docker images), managed Postgres in the same region with PITR, and a **separate VM** for Judge0 | Vercel (web) + separate worker host + Neon; Netlify (legacy) + worker elsewhere | The worker and runner need long-running processes. Keep writable state only in Postgres, and avoid ephemeral or read-only storage (REL-01). Final choice is OQ-15. |

### 7.3 Why PostgreSQL rather than MongoDB or local JSON

- **Local JSON** works for a single-user demo and nothing more. Concurrent student and admin writes, imports, audit logs and job state need atomic, multi-row transactions and durable storage. Many platforms run on ephemeral or read-only filesystems. **Rejected for any real deployment.**
- **MongoDB** (legacy) *could* work, but the domain is relational. Our invariants map naturally to declarative SQL constraints:
  - unique `(campus_id, roll_no)`;
  - one active enrolment per student;
  - one active campus-admin grant per user;
  - unique platform handles;
  - PR deduplication by GitHub ID;
  - weights totalling 100 (enforced in the app).

  Ranking queries (window functions), cohort aggregates and snapshot freezes are simpler and safer in Postgres. Legacy data is seed-only (OQ-16), so switching costs almost nothing.
- **Postgres also hosts the job queue** (pg-boss) and search (`pg_trgm`, `tsvector`). That means one stateful system to back up.

### 7.4 Workspace layout and commands

```
campus-msot/
├─ apps/
│  ├─ web/                 # Next.js 16: UI, Server Actions, route handlers, proxy.ts
│  └─ worker/              # pg-boss worker: syncs, recompute, imports, exports, snapshots, lifecycle
├─ packages/
│  ├─ db/                  # Drizzle schema, SQL migrations, seed scripts (dev/test/prod-bootstrap)
│  ├─ core/                # domain: authz (policies, Scope), DTO projectors, zod schemas,
│  │                       #   scoring engine (pure), URL/handle normalisers, CSV contracts
│  ├─ integrations/        # adapters: github, codeforces, leetcode, codechef, gfg, hackerrank,
│  │                       #   opportunity sources; shared HTTP client w/ rate limiter
│  ├─ ui/                  # design-system components (optional; may start inside apps/web)
│  └─ config/              # tsconfig, eslint, prettier presets
├─ content/                # seed practice content (markdown + yaml), imported into DB by script
├─ infra/
│  ├─ docker/              # Dockerfiles for web & worker, docker-compose for local dev (postgres, mailpit)
│  └─ runner/              # Judge0 deployment + hardening runbook (Phase 5b)
├─ docs/adr/               # architecture decision records
├─ AGENTS.md / CLAUDE.md   # agent notes (carry forward the Next 16 docs warning)
└─ plan.md
```

Planned root scripts (to be created in Phase 1):

| Command | Purpose |
|---|---|
| `pnpm install` | Install dependencies |
| `pnpm dev` | Run web, worker, Postgres and Mailpit together |
| `pnpm -F web dev` | Web app only |
| `pnpm -F worker dev` | Worker only |
| `pnpm db:generate` / `pnpm db:migrate` / `pnpm db:seed` | Generate migrations, apply them, seed data |
| `pnpm lint` / `pnpm typecheck` | Lint and type-check |
| `pnpm test` | Vitest |
| `pnpm test -- path/to/file.test.ts` | Run a single test file |
| `pnpm e2e` | Playwright |
| `pnpm bootstrap:super-admin --email <email>` | Create the first Super Admin (run on the server only) |

---

## 8. System architecture and deployment

### 8.1 Component diagram

```mermaid
flowchart TB
  subgraph Browser
    PUB[Public Practice UI<br/>static/cached]
    MEM[Member/Admin/HQ UI<br/>RSC + client islands]
    WRUN[In-browser runner<br/>Web Worker / Pyodide]
  end

  subgraph AppHost["App host (containers, India region)"]
    WEB["apps/web — Next.js 16<br/>proxy.ts (redirects only)<br/>Server Components · Server Actions · Route Handlers"]
    DAL["packages/core<br/>authz · Scope · DTO projectors · scoring · zod"]
    WK["apps/worker — pg-boss<br/>sync · recompute · import · export · snapshot · lifecycle"]
    INTG["packages/integrations<br/>adapters + rate-limited HTTP"]
  end

  subgraph Data
    PG[(PostgreSQL<br/>app data + pg-boss + sessions<br/>PITR backups)]
  end

  subgraph RunnerNet["Isolated runner VM (Phase 5b) — no secrets, no egress"]
    J0[Judge0 CE ≥1.13.1<br/>isolate sandbox]
  end

  subgraph External
    GH[GitHub GraphQL/REST]
    CF[Codeforces API]
    LC[LeetCode — manual by default]
    CC[CodeChef — manual by default]
    OPPS[Opportunity sources<br/>Adzuna API, ATS boards, RSS]
    MAIL[Email provider]
    TS[Cloudflare Turnstile]
  end

  PUB --> WEB
  MEM --> WEB
  WEB --> DAL --> PG
  WK --> DAL
  WK --> INTG --> GH & CF & OPPS
  WEB -->|enqueue| PG
  WEB -->|runner gateway, auth token, private network| J0
  WEB --> MAIL
  WEB --> TS
```

### 8.2 Boundaries and responsibilities

| Boundary | Responsibility | Never does |
|---|---|---|
| `proxy.ts` | Redirects unauthenticated requests away from `/app`, `/admin` and `/hq`; sets security headers; adds a request ID | Authorization decisions or data access |
| Server Components | Read through DAL functions that take a `Viewer`; render DTOs | Query the DB directly or pass raw rows to client components |
| Server Actions | `action(policy, zodSchema, handler)`: authenticate → validate → authorize → mutate in a transaction → audit → revalidate | Trust any client-supplied `campusId`, `studentId` or `role` |
| Route handlers | Exports, runner gateway, test and contest APIs, Better Auth | Return unprojected rows |
| `packages/core/authz` | `getViewer()`, `can()`, `scopeFor()`, field registry, projectors | Know about HTTP |
| `packages/core/scoring` | Pure function `(inputs, config) → ScoreResult`, with explanations | I/O |
| `apps/worker` | Every scheduled and long job; idempotent handlers; singleton keys | Serve HTTP (it exposes a health port only) |
| `packages/integrations` | Fetch, normalise and classify per platform; return `{data, availability, error}` | Write to the DB (the worker persists results) |
| Runner VM | Compile and run code under isolate limits | Hold app secrets, reach the internet, or reach the DB |

### 8.3 Background jobs

| Job | Trigger | Cadence (default, configurable) | Idempotency |
|---|---|---|---|
| `sync.github.student` | Handle linked or changed; manual resync; scheduler | Every 24 h per student (staggered); incremental via `updated:>last_sync` | singleton key `gh:{studentId}` |
| `sync.codeforces.batch` | Scheduler | Every 12 h: one `user.info` call for **all** handles (`;`-separated), then `user.rating` and `user.status` per handle at ≤ 1 request per 2 s | singleton `cf:batch` |
| `sync.leetcode.student` | Only if OQ-06 enables the adapter | Every 24 h, low concurrency | singleton `lc:{studentId}` |
| `sync.codechef.student` | Only if OQ-06 enables the adapter | Every 24 h | singleton |
| `readiness.recompute.student` | Any input change (debounced 60 s) | Event-driven | singleton `rdy:{studentId}` |
| `readiness.recompute.all` | Nightly; config activation | Daily 02:30 IST | singleton `rdy:all` |
| `readiness.ranks` | After recompute.all, or a batch of student recomputes | Event-driven (debounced 5 min) | singleton `rdy:ranks` |
| `readiness.snapshot` | HQ action | On demand | unique label |
| `opportunity.import.{source}` | Scheduler | Every 6–24 h per source | singleton per source |
| `opportunity.lifecycle` | Scheduler | Hourly: recompute `closing_soon` and `closed`; auto-archive N days after the deadline | singleton |
| `export.pdf` | User request | On demand | per `export_job` |
| `import.apply` | Admin confirms | On demand | `import_job` state machine |
| `email.send` | Domain events | On demand, with retries and backoff | message key |
| `maintenance.purge` | Scheduler | Daily: expired tokens, anonymous attempts > 30 days, export files > 24 h, old code submissions > 90 days | singleton |

Shared rules for every job:
- **Retries:** exponential backoff (30 s → 30 min), at most 5 attempts.
- **Failure handling:** after the last attempt, set the sync state to `fetch_failed` with a reason, and surface it in `/hq/jobs`.

### 8.4 Deployment topology (recommended default; OQ-15)

| Unit | Spec (initial) | Notes |
|---|---|---|
| `web` | 2 containers × (1 vCPU, 1–2 GB) behind HTTPS load balancer | Stateless; sessions live in the DB |
| `worker` | 1 container × (1 vCPU, 1 GB) | A second replica is safe, because pg-boss locks jobs |
| Postgres | Managed, 2 vCPU / 4 GB, PITR ≥ 7 days, daily logical dump to separate encrypted storage | Same region as app |
| Runner VM (5b) | 2–4 vCPU / 4–8 GB, dedicated, private network only, egress blocked by firewall | Rebuildable from `infra/runner`; patched monthly |
| Environments | `local` (docker-compose), `staging` (anonymised seed data), `production` | Each has its own DB, secrets and OAuth apps |
| CI/CD | GitHub Actions: lint → typecheck → unit → integration (Postgres service) → build → E2E (staging) → deploy | Migrations run as a separate release step before rollout |

---

## 9. Data model

### 9.1 Conventions

- **Keys:** primary keys are `uuid` (v7, time-ordered). External IDs are stored separately (for example, GitHub numeric IDs).
- **Timestamps:**
  - Every table has `created_at` and `updated_at` (`timestamptz`, UTC).
  - The UI displays times in **Asia/Kolkata**.
  - Every deadline stores an explicit time zone.
- **Deletes:** there are no hard deletes of business records. Use `status` or `archived_at` instead. Personal data is deleted only through the retention policy (§10.6).
- **Case:** `citext` for emails, domains, slugs and handles that are case-insensitive.
- **Tenant column:** every campus-owned table has `campus_id NOT NULL` with an index. The DAL always filters on it.
- **Money:** `numeric(12,2)` plus `currency char(3)`.
- **Scores:** stored as `numeric(5,1)`. The engine computes in tenths, as integers, to avoid floating-point drift.

### 9.2 Entity-relationship overview (core)

```mermaid
erDiagram
  CAMPUS ||--o{ BATCH : has
  BATCH ||--o{ SECTION : has
  ACADEMIC_SESSION ||--o{ BATCH_SESSION_YEAR : maps
  BATCH ||--o{ BATCH_SESSION_YEAR : maps
  CAMPUS ||--o{ STUDENT : enrols
  STUDENT ||--o{ ENROLMENT : "history (1 active)"
  BATCH ||--o{ ENROLMENT : ""
  SECTION ||--o{ ENROLMENT : ""
  USER ||--o| STUDENT : "links (after activation)"
  USER ||--o{ ROLE_ASSIGNMENT : grants
  CAMPUS ||--o{ ROLE_ASSIGNMENT : scopes
  STUDENT ||--|| STUDENT_PROFILE : has
  STUDENT ||--o{ EXTERNAL_ACCOUNT : links
  EXTERNAL_ACCOUNT ||--|| PLATFORM_SYNC_STATE : tracks
  STUDENT ||--o{ CODING_METRICS_CURRENT : "per platform"
  STUDENT ||--o{ GH_PULL_REQUEST : authored
  GH_REPOSITORY ||--o{ GH_PULL_REQUEST : contains
  STUDENT ||--o{ WORK_ITEM : submits
  WORK_ITEM ||--o{ WORK_REVIEW : reviewed
  STUDENT ||--o{ ASSESSMENT_SCORE : takes
  ASSESSMENT_TYPE ||--o{ ASSESSMENT_SCORE : ""
  STUDENT ||--o{ SEMESTER_RESULT : ""
  STUDENT ||--o{ INTERNAL_ASSESSMENT : "MST/UT"
  SCORING_CONFIG_VERSION ||--o{ READINESS_SCORE_CURRENT : used_by
  READINESS_SNAPSHOT ||--o{ READINESS_SNAPSHOT_ROW : freezes
  OPPORTUNITY ||--o{ OPPORTUNITY_TARGET_CAMPUS : targets
  OPPORTUNITY_SOURCE ||--o{ OPPORTUNITY_CANDIDATE : imports
```

### 9.3 Tenancy and organisation

| Table | Key fields | Constraints and indexes |
|---|---|---|
| `campus` | `slug citext`, `name`, `display_label`, `city`, `state`, `status (active/inactive/archived)`, `settings jsonb` | `UNIQUE(slug)` |
| `academic_session` | `label ('2026-27')`, `starts_on`, `ends_on`, `is_current` | `UNIQUE(label)`; partial `UNIQUE(is_current) WHERE is_current` |
| `program` | `code ('BTECH-CSE')`, `name`, `duration_years` | `UNIQUE(code)`. Used for opportunity eligibility (degree and branch). |
| `batch` | `campus_id`, `program_id?`, `start_year`, `end_year`, `label ('2025–2029')`, `status` | `UNIQUE(campus_id, program_id, start_year)` |
| `section` | `batch_id`, `code ('A')` | `UNIQUE(batch_id, code)` |
| `batch_session_year` | `batch_id`, `session_id`, `year_of_study (1–6)` | `PK(batch_id, session_id)`. **Year of study is explicit data**, so it never drifts and needs no code change when a new session starts. |
| `allowed_email_domain` | `domain citext`, `kind (student/staff)`, `campus_hint_id?`, `active` | `UNIQUE(domain, kind)` |
| `system_setting` | `key`, `value jsonb`, `updated_by` | `PK(key)`. Each key has a Zod schema (privacy, leaderboard scope, thresholds, rate limits, OSS policy pointer, …). |

Seed defaults (dev and staging):
- **Campuses:** `ghaziabad` "Ghaziabad"; `bangalore` "Rathinam · Bangalore (confirm)"; `jaipur` "Jaipur".
- **Batches:**
  - Ghaziabad and Bangalore each get 2026–2030 (Year 1) and 2025–2029 (Year 2).
  - Jaipur gets 2026–2030 (Year 1).
- **Sections:** A and B.
- **Test data:** 60 dummy students per batch, 300 in total.

### 9.4 Identity, roles and students

| Table | Key fields | Constraints and indexes |
|---|---|---|
| `user` (Better Auth) | `email citext`, `email_verified`, `name`, `status (active/disabled)`, `two_factor_enabled` | `UNIQUE(email)` |
| `session` / `account` / `verification` (Better Auth) | Standard tables: hashed session token, expiry, IP hash, user agent | Index `(user_id)` |
| `activation_token` | `student_id`, `token_hash`, `expires_at`, `used_at`, `attempts` | `UNIQUE(token_hash)` |
| `role_assignment` | `user_id`, `role (campus_admin/super_admin/content_editor)`, `campus_id?`, `title?`, `granted_by`, `granted_at`, `revoked_by?`, `revoked_at?`, `reason` | `CHECK (role='campus_admin') = (campus_id IS NOT NULL)`; partial `UNIQUE(user_id) WHERE role='campus_admin' AND revoked_at IS NULL`; partial `UNIQUE(user_id, role) WHERE revoked_at IS NULL` |
| `student` | `campus_id`, `roll_no citext`, `full_name`, `official_email citext`, `phone?`, `status (invited/active/inactive/graduated/transferred)`, `user_id? (unique)`, `activated_at`, `deactivated_at`, `deactivation_reason` | `UNIQUE(campus_id, roll_no)`; `UNIQUE(official_email)`; `UNIQUE(user_id)`. Import rejects a `roll_no` that already exists on another campus (OQ-03 may promote this to a global unique constraint). |
| `enrolment` | `student_id`, `batch_id`, `section_id?`, `starts_on`, `ends_on?`, `is_active`, `reason (admission/section_change/transfer/repeat)` | Partial `UNIQUE(student_id) WHERE is_active` (**one active batch**); a trigger asserts batch and section belong to the student's campus |
| `student_profile` | `student_id PK`, `bio (≤ 600)`, `skills text[] (≤ 30)`, `interests text[]`, `track`, `github_url`, `linkedin_url`, `resume_url`, `portfolio_url`, `other_links jsonb (≤ 5)`, `share_resume_with_members bool`, `profile_completed_at` | — |
| `field_visibility_override` | `student_id`, `field_key`, `audience` | A student can only *narrow* visibility, or opt in where the field registry allows it |

### 9.5 Platforms, open source and metrics

| Table | Key fields | Constraints and indexes |
|---|---|---|
| `external_account` | `student_id`, `platform (github/leetcode/codeforces/codechef/gfg/hackerrank)`, `handle`, `handle_normalized citext`, `profile_url`, `platform_user_id?` (GitHub numeric ID from OAuth), `ownership_verified_at?`, `active` | Partial `UNIQUE(platform, handle_normalized) WHERE active`; partial `UNIQUE(student_id, platform) WHERE active` |
| `platform_sync_state` | `external_account_id PK`, `status (pending_first_sync/ok/stale/fetch_failed/not_found/private/not_available/manual_pending/manual_verified)`, `last_attempt_at`, `last_success_at`, `next_due_at`, `consecutive_failures`, `failure_reason`, `adapter_version` | Index `(status)`, `(next_due_at)` |
| `coding_metrics_current` | `student_id`, `platform`, `rating?`, `max_rating?`, `rank_title?`, `stars?`, `solved_total?`, `solved_easy?`, `solved_medium?`, `solved_hard?`, `contests_count?`, `global_rank?`, `streak_current?`, `streak_max?`, `problem_points?` (derived), `field_availability jsonb`, `source (api/manual)`, `verified_by?`, `as_of` | `PK(student_id, platform)`; indexes `(platform, rating DESC)`, `(platform, problem_points DESC)`, `(platform, solved_total DESC)`. NULL means "not available", which is different from 0. |
| `coding_metrics_history` | Same columns plus `captured_at` | Weekly rows, for trends |
| `manual_stat_submission` | `student_id`, `platform`, `payload jsonb`, `evidence_url`, `status (pending/verified/rejected)`, `reviewed_by`, `reason` | Feeds `coding_metrics_current` when verified |
| `gh_owner` | `github_id`, `login`, `type (User/Organization)`, `html_url` | `UNIQUE(github_id)` |
| `gh_repository` | `github_id`, `owner_id`, `full_name`, `is_fork`, `is_private=false`, `html_url` | `UNIQUE(github_id)` |
| `gh_pull_request` | `github_id`, `node_id`, `repository_id`, `student_id`, `author_github_id`, `number`, `title`, `html_url`, `state (open/closed)`, `merged_at?`, `closed_at?`, `gh_created_at`, `gh_updated_at`, `is_draft`, `qualifying bool`, `disqualify_reason?` (self_owned/bot/excluded_owner/spam_label/before_window/admin_disqualified), `disqualified_by?`, `last_synced_at` | `UNIQUE(github_id)` (**PR dedup**); indexes `(student_id, qualifying, merged_at)`, `(repository_id)` |
| `oss_policy_version` | `rules jsonb`, `active`, `created_by` | One active |
| `oss_metrics_current` | `student_id PK`, `total_qualifying`, `open`, `merged`, `closed_unmerged`, `repos_count`, `orgs_count`, `merged_external_verified`, `last_pr_at`, `as_of` | Indexes on each count column (DESC) |
| `github_activity_current` | `student_id PK`, `contributions_365d`, `restricted_contributions_365d`, `as_of` | Feeds the Projects & GitHub score |

### 9.6 Work items and verification

| Table | Key fields | Constraints and indexes |
|---|---|---|
| `work_item` | `student_id`, `campus_id` (denormalised for scope), `kind (project/achievement/certificate/hackathon/oss_evidence/oss_program)`, `status (draft/pending/verified/rejected/correction_pending)`, `version int`, `title`, `submitted_at`, `verified_at`, `supersedes_id?` (correction flow), `deleted_at?` | Indexes `(campus_id, status, submitted_at)` (queue); `(student_id, kind, status)` |
| `project` | `work_item_id PK`, `short_desc (≤ 160)`, `long_desc (≤ 4000)`, `category (personal/group/academic/client/startup/other)`, `role`, `tech_tags text[] (≤ 15)`, **`live_url NOT NULL`**, `repo_url?`, `demo_video_url?`, `has_real_users bool`, `real_users_evidence?`, `team jsonb`, `started_on?`, `completed_on?` | `CHECK live_url ~ '^https://'` |
| `achievement` | `work_item_id PK`, `description`, `issuer`, `event_name`, `achieved_on`, `result_rank`, `category`, `proof_url`, `related_url?` | — |
| `certificate` | `work_item_id PK`, `issuer`, `area`, `grade?`, `issued_on`, `credential_id?`, **`verification_url NOT NULL`** | — |
| `hackathon_entry` | `work_item_id PK`, `event_name`, `organiser`, `level (college/state/national/international)`, `result (participant/finalist/winner)`, `event_date`, `proof_url`, `project_work_item_id?` | — |
| `oss_evidence` | `work_item_id PK`, `pr_url`, `forge (github/gitlab/other)`, `gh_pull_request_id?` | For PRs the sync cannot see, such as non-GitHub forges |
| `oss_program` | `work_item_id PK`, `program (gsoc/lfx/outreachy/mlh_fellowship/other)`, `year`, `org`, `proof_url` | Counts toward the full-marks rule (§13) |
| `work_review` | `work_item_id`, `item_version`, `reviewer_user_id`, `decision (verified/rejected)`, `mentor_rating smallint (1–5)?`, `live_link_ok bool?`, `real_users_confirmed bool?`, `student_reason?`, `private_note?`, `decided_at` | `CHECK reviewer ≠ owner` (enforced in the app, plus a trigger that compares `reviewer.user_id` with `student.user_id`) |

### 9.7 Opportunities, events and clubs

| Table | Key fields | Constraints and indexes |
|---|---|---|
| `opportunity` | `category (hackathon/fellowship/internship/job/other)`, `subcategory? (campus_ambassador/workshop/competition/event/community/programme/other)`, `title`, `organiser`, `description_md`, `apply_url`, `source_url?`, `source_id?`, `source_external_id?`, `origin (manual/imported)`, `mode (remote/hybrid/onsite)`, `locations text[]`, `is_paid bool?`, `comp_min?`, `comp_max?`, `currency?`, `comp_period (hour/month/year/total/stipend_total)?`, `opens_at?`, `deadline_at?`, `deadline_tz`, `starts_on?`, `ends_on?`, `publish_status (draft/published/archived)`, `elig_years int[]`, `elig_degrees text[]`, `elig_branches text[]`, `elig_min_age?`, `elig_max_age?`, `elig_gender (any/women_only/women_and_nonbinary/other)`, `elig_gender_note?`, `elig_regions text[]`, `experience_level?`, `skills text[]`, `required_documents text[]`, `eligibility_notes`, `contact?`, `banner_url?`, `owner_scope (campus/global)`, `owner_campus_id?`, `targets_all bool`, `dedupe_key`, `source_verified_at?`, `last_checked_at?`, `created_by`, `updated_by` | Partial `UNIQUE(source_id, source_external_id)`; index `(publish_status, deadline_at)`; GIN `(skills)`, GIN trigram on `title, organiser`; `tsvector` FTS |
| `opportunity_target_campus` | `opportunity_id`, `campus_id` | `PK(opportunity_id, campus_id)`. A campus-owned listing has exactly its own campus. |
| `opportunity_source` | `name`, `kind (api/rss/ats_board)`, `config jsonb`, `attribution_text`, `terms_url`, `auto_publish`, `enabled`, `last_run_at`, `last_status` | — |
| `opportunity_candidate` | `source_id`, `source_external_id`, `raw jsonb`, `normalized jsonb`, `dedupe_key`, `possible_duplicate_of?`, `status (new/approved/rejected/merged)`, `reviewed_by` | `UNIQUE(source_id, source_external_id)` |
| `opportunity_bookmark` | `student_id`, `opportunity_id` | `PK(student_id, opportunity_id)` |
| `event` | `campus_id?` (NULL means global, HQ only), `club_id?`, `title`, `description_md`, `poster_url?`, `registration_url`, `starts_at`, `ends_at`, `category`, `visibility (members/public)` | Index `(campus_id, starts_at)` |
| `club` | `campus_id`, `slug`, `name`, `category`, `description`, `logo_url?`, `lead_student_id?`, `mentors jsonb` | `UNIQUE(campus_id, slug)` |
| `club_membership` | `club_id`, `student_id`, `role (member/lead)` | `PK(club_id, student_id)` |

### 9.8 Academics and assessments

| Table | Key fields | Constraints and indexes |
|---|---|---|
| `academic_profile` | `student_id PK`, `tenth_pct numeric(5,2)?`, `twelfth_pct?`, `cgpa numeric(4,2)?`, `active_backlogs smallint`, `attendance_pct numeric(5,2)?`, `as_of`, `updated_by` | `CHECK 0 ≤ pct ≤ 100`, `0 ≤ cgpa ≤ 10`, `backlogs ≥ 0` |
| `semester_result` | `student_id`, `semester_no (1–12)`, `session_id`, `sgpa numeric(4,2)`, `published_on?`, `updated_by` | `UNIQUE(student_id, semester_no)` |
| `internal_assessment` | `student_id`, `session_id`, `semester_no`, `kind (MST/UT)`, `sequence`, `subject?`, `score`, `max_score`, `held_on`, `updated_by` | `UNIQUE(student_id, session_id, semester_no, kind, sequence, subject)`; `CHECK 0 ≤ score ≤ max_score` |
| `assessment_type` | `code (aptitude/mock_interview/group_discussion/dsa/os/dbms/cn/oop/system_design)`, `name`, `max_score`, `score_area`, `active` | `UNIQUE(code)`. Defaults per MP §10.2. |
| `assessment_score` | `student_id`, `assessment_type_id`, `assessed_on date`, `score`, `max_score_at_entry`, `evaluator_user_id`, `source (manual/online_test)`, `test_attempt_id?`, `notes?` | **`UNIQUE(student_id, assessment_type_id, assessed_on)`**, so saving again on the same day is an upsert. Index `(student_id, assessment_type_id, assessed_on DESC)` gives the latest. |

All academic tables are written only by Super-Admin policies. Each write produces an `audit_log` row with before and after values.

### 9.9 Readiness

| Table | Key fields | Constraints and indexes |
|---|---|---|
| `scoring_config_version` | `version int`, `status (draft/active/retired)`, `config jsonb` (weights, sub-weights, constants, thresholds; validated by Zod), `note`, `created_by`, `activated_by`, `activated_at` | `UNIQUE(version)`; partial `UNIQUE(status) WHERE status='active'` |
| `readiness_score_current` | `student_id PK`, `config_version_id`, `total`, `academics`, `dsa`, `projects_github`, `cs_fundamentals`, `open_source`, `hackathons`, `communication_aptitude`, `category`, `explanation jsonb` (components, missing items, next steps), `batch_rank`, `batch_size`, `campus_rank`, `campus_size`, `msot_rank`, `msot_size`, `input_hash`, `computed_at` | Indexes `(category)`, `(total DESC)` |
| `readiness_snapshot` | `label ('2026-Q4')`, `taken_at`, `taken_by`, `config_version_id`, `note`, `status (running/complete/failed)` | `UNIQUE(label)`; `CHECK label ~ '^\d{4}-Q[1-4]$'` |
| `readiness_snapshot_row` | `snapshot_id`, `student_id`, `campus_id`, `batch_id`, `section_id`, every score column, `category`, ranks and sizes | `PK(snapshot_id, student_id)`; index `(snapshot_id, campus_id, batch_id)` |

### 9.10 Interview Practice

| Table | Key fields | Notes |
|---|---|---|
| `practice_category` | `slug`, `title`, `order`, `parent_id?` | Hierarchy: DSA › Trees, Languages › Java, … |
| `topic` | `slug`, `category_id`, `title`, `summary`, `body_md`, `difficulty?`, `tags text[]`, `status (draft/in_review/published)`, `published_version_id` | `UNIQUE(slug)` |
| `content_version` | `entity_type`, `entity_id`, `version`, `body jsonb`, `author_id`, `created_at` | Full history and rollback |
| `roadmap` / `roadmap_step` | `slug`, `title`, `track`; steps reference topics and questions; `roadmap_step.week?` groups steps into weekly plans ("Week 1", "Week 2") | Role tracks and weekly practice plans |
| `promo_banner` | `title`, `subtitle`, `speaker_name?`, `starts_at?`, `badge_text?` (e.g. "Certificate included"), `cta_label`, `cta_url`, `image_url?` (URL only), `event_id?`, `active_from`, `active_to`, `order`, `status` | HQ-managed carousel on the practice landing page. Links only to public pages (§11.14.1). |
| `whats_new_item` | `title`, `summary`, `link_url`, `kind (content/contest/feature/plan)`, `published_at` | "What's new" feed on the practice landing page |
| `practice_stats_current` | `student_id PK`, `solved`, `attempted`, `accuracy`, `practice_points`, `as_of` | For signed-in students only. Feeds the private cohort practice leaderboard. **Not** a readiness input. |
| `resource_link` | `topic_id`, `title`, `url`, `kind`, `licence_note` | External reading |
| `diagram` | `slug`, `topic_id?`, `kind (mermaid/svg_text/interactive)`, `source text`, `component_key?`, `alt_text`, `long_description_md`, `status` | SVG stored as **sanitised text**, not as an upload |
| `question` | `slug`, `type (coding/mcq/short_answer)`, `title`, `statement_md`, `difficulty (easy/medium/hard)`, `topic_ids`, `company_tags text[]`, `hints jsonb`, `editorial_md`, `licence (original/cc-by/licensed/other)`, `source_note`, `status` | Company tags only where licensing permits |
| `coding_spec` | `question_id PK`, `constraints_md`, `input_format_md`, `output_format_md`, `time_limit_ms`, `memory_limit_kb`, `languages text[]`, `starter_code jsonb`, `checker (exact/trimmed/token/float_eps)`, `float_eps?`, `reference_solution` (**never sent to clients**) | — |
| `test_case` | `question_id`, `kind (sample/hidden)`, `input`, `expected_output`, `weight`, `order` | Hidden cases are **never** serialised to the browser |
| `mcq_option` | `question_id`, `text_md`, `is_correct` (server-only), `explanation_md` | — |
| `short_answer_key` | `question_id`, `accepted jsonb` (normalised answers, regex, numeric tolerance) | Server-side grading |
| `test_paper` | `slug`, `title`, `kind (topic/full_mock/dsa/aptitude/cs_fundamentals/system_design)`, `mode (practice/timed)`, `duration_min`, `negative_marking`, `shuffle`, `counts_for_readiness bool`, `assessment_type_id?`, `status` | — |
| `test_paper_item` | `paper_id`, `question_id`, `section`, `marks`, `order` | — |
| `test_attempt` | `paper_id`, `participant (anonymous/student)`, `anon_token_hash?`, `student_id?`, `started_at`, `deadline_at`, `submitted_at?`, `status`, `answers jsonb`, `flags jsonb` (marked for review), `score`, `accuracy`, `time_taken_s`, `breakdown jsonb` | Anonymous rows are purged after 30 days |
| `contest` | `slug`, `title`, `starts_at`, `ends_at`, `rules_md`, `scoring (icpc/points)`, `penalty_min`, `freeze_minutes?`, `status` | — |
| `contest_problem` | `contest_id`, `question_id`, `label`, `points` | — |
| `contest_participant` | `contest_id`, `kind (anonymous/student)`, `display_name`, `anon_token_hash?`, `student_id?`, `show_real_name bool` (default false) | `UNIQUE(contest_id, display_name)`; `UNIQUE(contest_id, anon_token_hash)` |
| `contest_submission` | `participant_id`, `problem_id`, `language`, `source_code` (retained 90 days), `verdict`, `score`, `runtime_ms`, `memory_kb`, `submitted_at`, `judge_token` | Index `(participant_id, problem_id, submitted_at)` |
| `practice_progress` | `student_id`, `question_id`, `status (attempted/solved)`, `last_at` | Signed-in students only |
| `runner_usage` | `bucket_key` (hash of IP or user), `window_start`, `count` | For rate limiting |

### 9.11 Operations

| Table | Key fields | Notes |
|---|---|---|
| `audit_log` | `at`, `actor_user_id?`, `actor_roles text[]`, `campus_id?`, `action`, `entity_type`, `entity_id`, `before jsonb`, `after jsonb`, `meta jsonb` (filters, row counts), `ip_hash`, `user_agent`, `request_id` | **Append-only.** The app's DB role has `INSERT, SELECT` and no `UPDATE` or `DELETE`. Index `(campus_id, at DESC)`, `(entity_type, entity_id)`. |
| `import_job` / `import_job_row` | `kind (students/academics/assessments)`, `campus_id`, `created_by`, `file_name`, `file_sha256`, `status (validated/confirmed/applied/failed/expired/cancelled)`, `summary jsonb`; per row: `row_no`, `action (create/update/unchanged/reject)`, `errors jsonb`, `parsed jsonb` | The raw CSV file is not kept. Only parsed rows are stored, for 30 days. |
| `export_job` | `requested_by`, `list_key`, `format (csv/pdf)`, `filters jsonb`, `scope jsonb`, `row_count`, `status`, `file bytea?` (PDF only), `expires_at` | PDF bytes are deleted after 24 h |
| `notification` | `user_id`, `kind`, `payload`, `read_at` | In-app notifications (verification decisions, deadlines) |
| pg-boss schema | Managed by pg-boss | Job state and history |

### 9.12 Migrations and seeds

- **Migrations:** `drizzle-kit generate` produces SQL migrations. They are reviewed in pull requests and applied with `pnpm db:migrate` as a release step. Changes follow expand → migrate → contract, so they never break the running version. Destructive changes need two releases.
- **Seeds:**
  - `seed:dev` creates the 3 campuses, batches, sections, 300 dummy students, sample metrics, opportunities and practice content.
  - `seed:prod-bootstrap` creates only the scoring config v1, assessment types and settings defaults. It **never** creates users.
- **Legacy data:** if a production MongoDB with real data exists (OQ-16), a one-off script exports it to CSV, and the data enters through the normal import path, which validates it and leaves an audit trail.

---

## 10. Authentication, authorization, privacy and security design

### 10.1 Authentication

1. **Students:** roster activation, then email and password (§6.2), with optional workspace SSO (OQ-02c). The hasher is **scrypt** (Better Auth default) or **argon2id**. Passwords are at least 10 characters. A check against a breached-password list is optional (OQ-23).
2. **Sessions:**
   - DB-backed, with a random token. Only its hash is stored.
   - Cookie: `__Secure-` prefix, `HttpOnly; Secure; SameSite=Lax; Path=/`.
   - Students: 7-day rolling expiry.
   - Admin grants: 12 h absolute and 2 h idle.
   - Logging out revokes the session. "Sign out everywhere" revokes all of a user's sessions.
3. **Re-authentication for sensitive actions:** password (or TOTP) within the last 15 min before:
   - role changes;
   - academic edits and imports;
   - scoring activation;
   - snapshot creation;
   - bulk exports with private fields;
   - domain or privacy settings changes.
4. **MFA:** TOTP is **mandatory for Super Admin** and recommended for campus admins (HQ can enforce it).
5. **Staff accounts:** Super Admin invites staff by email. The address must be on an allowed staff domain, or HQ grants an explicit exception, which is audited. The staff member opens a single-use link and sets a password plus TOTP.
6. **Bootstrap:** `pnpm bootstrap:super-admin --email` runs from a shell on the server. It creates the first Super Admin with a forced password reset and TOTP enrolment, and it is audited. There are no default credentials anywhere.
7. **Password reset:** a single-use token valid for 30 min with a generic response. On reset, all sessions are revoked and a notification email is sent.
8. **Rate limits** (DB-backed, so they work across instances):

   | Action | Limit |
   |---|---|
   | Login | 5 per 15 min per email, 30 per 15 min per IP |
   | Activation | 5 per hour per email, 20 per hour per IP |
   | Reset | 3 per hour per email |
   | Roll-number attempts | 5 per token |

### 10.2 Authorization architecture

```ts
// packages/core/authz — illustrative contract, not final code
type Viewer = {
  userId: string;
  student?: { id: string; campusId: string; batchId: string; status: 'active' | ... ; profileComplete: boolean };
  grants: Array<{ role: 'campus_admin'; campusId: string; title: AdminTitle } | { role: 'super_admin' } | { role: 'content_editor' }>;
};
// Scope is a branded type: only authz can construct it.
type Scope = Brand<{ campusIds: string[] | 'all'; batchIds?: string[]; ownStudentId?: string; audience: Audience }, 'Scope'>;

can(viewer, action: Action, resource: ResourceRef): Decision      // allow | deny(reason)
scopeFor(viewer, module: Module, intent: 'read' | 'write'): Scope  // throws if no access
project<T>(row: T, entity: EntityKey, audience: Audience): DTO     // field allowlist via registry
```

- **All DAL functions take a `Scope`.** For example, `listStudents(scope, filters)` or `getStudent(scope, id)`. Because `Scope` is a branded type, code cannot query student data without first going through authz. A CI lint rule bans importing `packages/db` from `apps/web` anywhere except the DAL.
- **Every list query** applies `WHERE campus_id = ANY(scope.campusIds)`, plus a cohort or ownership filter, inside the query builder. Filtering is never done after fetching.
- **Every read by ID** includes the scope predicate. A miss returns **404**.
- **Every response** goes through `project()` with explicit allowlists. A unit test asserts that each DTO's keys are a subset of the allowlist for its audience. Spreading DB rows into a response is forbidden by an ESLint rule.
- **Every mutation** goes through `action(policy, schema, handler)`:
  1. `getViewer()`
  2. `schema.parse(input)`
  3. `policy(viewer, input)` (re-load the target with scope)
  4. a transaction
  5. `audit()`
  6. `revalidateTag()`
- **Fields a client must not set** (`campus_id`, `student_id`, `status`, `verified_*`, `role`) are dropped by the schemas and set on the server.
- **Defence in depth (Phase 6, optional):** Postgres Row-Level Security on campus-scoped tables. The transaction sets `app.campus_ids` with `SET LOCAL`, so a bug in the DAL still cannot cross tenants. This is evaluated after the core is stable, because it adds complexity around connection pooling.

### 10.3 Tenant isolation test harness (required)

Fixtures:
- Two campuses, G and J.
- Users:
  - `stuG1`, `stuG2` (same batch), `stuG3` (another batch), `stuJ1`;
  - `caG` (staff), `presG` (student and President of G), `caJ`;
  - `sa`, `editor`;
  - `anon`.

An automated **authorization matrix test** runs over every registered action and route:
- It checks allow or deny against the expected matrix (§4.3).
- For reads, it also asserts that no forbidden keys appear in the payload, such as `phone`, `private_note`, `roll_no` for students, or academic fields.
- It tampers with `campusId`, `studentId` and other IDs in path, query and body, and expects 404 or 403.

The matrix lives as data (`authz.matrix.ts`), so a new action without a matrix entry fails CI.

### 10.4 Privacy controls

| Control | Implementation |
|---|---|
| No anonymous student data | Member, admin and HQ routes require a session. The `/app`, `/admin`, `/hq` and `/api` prefixes are excluded from the sitemap and blocked in `robots.txt`, with a noindex header and `Cache-Control: private, no-store`. No student data appears in public pages, OG images or metadata. |
| Field registry | `fields.ts` declares `{ key, entity, maxAudience, defaultAudience, sensitive }`. HQ settings can only narrow the audience. Students can opt in where allowed (resume → members). |
| Private notes | `work_review.private_note` is never in a student projection. A test asserts this. |
| Review-state honesty | `verified` badges come only from `work_item.status = 'verified'`. Scoring reads only verified rows. |
| Directory hygiene | Deactivated, graduated and transferred students are excluded from active lists. |
| Logs | No passwords, tokens or full IPs (they are hashed). Personal data in logs is kept to the minimum. |
| Data subject rights | Students can download their own data (JSON/CSV). Deletion and erasure follow the retention policy and a legal review (OQ-24, India's DPDP Act). |

### 10.5 Application security controls

| Threat | Control |
|---|---|
| CSRF | Server Actions (POST, with Next's origin check) plus `SameSite=Lax` cookies. Route handlers that change state require a same-origin `Origin` or `Referer` and a JSON content type. |
| XSS | React escaping. Markdown goes through rehype-sanitize (no raw HTML, allowlisted tags). Strict **CSP with nonces** (`default-src 'self'`, no `unsafe-inline` scripts). Pyodide and the runner worker load from self-hosted assets. Mermaid renders with `securityLevel: 'strict'`. SVG text is sanitised (DOMPurify on the server). |
| Malicious links | URLs are validated with zod: `https:` only (`http:` is rejected), no credentials, maximum length 2048. Platform fields must match host and path patterns (§11.2). Rendered links use `target="_blank" rel="noopener noreferrer nofollow ugc"` and show the hostname. Display is optional. |
| SQL injection | Drizzle builds parameterised queries. Raw SQL only through tagged `sql` templates. A lint rule forbids string-concatenated SQL. |
| Command injection | The app never shells out. The runner gateway sends only a whitelisted `language_id`, `source_code` and `stdin` with fixed limits. **It never forwards `command_line_arguments`, `compiler_options` or network flags.** That newline-injection vector was behind a 2024 Judge0 sandbox escape. |
| SSRF | The server does **not** fetch user-supplied URLs. Adapters call fixed hosts only, with path-encoded handles. If link checking is added later, it goes through a safe fetcher: DNS resolution followed by a block on private, link-local and metadata ranges; no redirects to blocked ranges; 5 s timeout; 1 MB cap. |
| Mass assignment | Zod `strict()` schemas for each action. Fields that only the server sets are never accepted. |
| Brute force and abuse | Rate limits (§10.1.8). Turnstile on anonymous runner and contest endpoints and after activation thresholds. A runner quota per IP and per token. |
| Secrets | Environment variables or the host's secret manager. A `.env.example` with no values is committed. Separate GitHub App or OAuth credentials per environment. Rotation is documented. |
| Third-party tokens | GitHub: an **org-owned GitHub App** with read-only metadata (public data only) or a fine-grained token with public-read access only, held on the server. Students never provide tokens. OAuth for verifying GitHub identity requests **no scopes**. |
| Dependency risk | `pnpm audit` in CI, Renovate or Dependabot, lockfile committed, `pnpm` `onlyBuiltDependencies` allowlist. |
| Headers | HSTS, `X-Content-Type-Options`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `frame-ancestors 'none'` (except the runner iframe, which is same-origin and sandboxed). |

### 10.6 Retention, deactivation, deletion and archive (PRIV-07; owner to confirm in OQ-24)

| Data | Default retention |
|---|---|
| Active student data | While enrolled, plus 2 years after graduation (alumni access to be decided) |
| Deactivated student | Kept read-only, hidden from active views. Personal contact fields are cleared after 2 years. Snapshots keep only scores and IDs. |
| Audit log | 5 years |
| Anonymous test attempts | 30 days |
| Contest submissions (source) | 90 days. Results kept. |
| Import rows | 30 days. Export files 24 h. |
| Sessions and tokens | Purged at expiry |
| Archived campus | Read-only. Hidden from public pages. Data kept. |

---

## 11. Module-by-module feature plan

Each module lists its screens, operations, validations, key server responsibilities and requirement IDs.

### 11.1 Campus, session, batch and section management (HQ-02, CAMP-01)

- **Screens:** campus list (status, student count, admins), campus editor, structure editor (sessions, batches, sections, the year map).
- **Operations:**
  - Create, edit, deactivate and archive campuses.
  - Add an academic session and mark it current. When a session is marked current, the system proposes `batch_session_year` rows by incrementing each batch's year, for confirmation.
  - Add and close batches. Add and rename sections.
- **Validation:**
  - The slug is `^[a-z0-9-]{2,40}$`, unique, and immutable after students exist (renaming is aliased).
  - A campus cannot be archived while it has active admin grants or active students. The UI offers bulk actions to resolve this first.
- **Server:** HQ-only policies. Every change is audited.

### 11.2 Student profile and links (PROF-01–06)

- **Screens:** onboarding wizard, Edit Profile (sections: About, Links, Coding Profiles, Projects, Achievements, Certificates, Sharing), Preview as member.
- **Normalisation rules** (accept a handle or a URL, then store the normalised handle and canonical URL):

  | Platform | Accepted input | Canonical URL | Handle rule |
  |---|---|---|---|
  | GitHub (required) | `github.com/<u>`, `@u`, `u` | `https://github.com/<u>` | 1–39 characters, alphanumeric or `-`, no leading or trailing `-`, no `--` |
  | LinkedIn (required) | `linkedin.com/in/<slug>` (including `www.` and country subdomains) | `https://www.linkedin.com/in/<slug>` | 3–100 characters `[A-Za-z0-9-]`. Company and other paths are rejected. |
  | Resume (required) | Any `https://` URL. The UI suggests Google Drive, OneDrive or Dropbox share links. | As entered (tracking parameters stripped) | Warn, but do not block, if the host is not on the suggested list. The server never fetches it. |
  | LeetCode (required) | `leetcode.com/u/<u>`, `leetcode.com/<u>`, `u` | `https://leetcode.com/u/<u>/` | `[A-Za-z0-9_-]{1,40}` (verify in Phase 0) |
  | Codeforces | `codeforces.com/profile/<h>`, `h` | `https://codeforces.com/profile/<h>` | `[A-Za-z0-9_.-]{3,24}`. Validated through `user.info` at link time. |
  | CodeChef | `codechef.com/users/<h>`, `h` | `https://www.codechef.com/users/<h>` | `[a-z0-9_]{1,40}` |
  | GeeksforGeeks | `geeksforgeeks.org/user/<h>` or `auth.geeksforgeeks.org/user/<h>` | `https://www.geeksforgeeks.org/user/<h>/` | Pattern check only |
  | HackerRank | `hackerrank.com/profile/<h>`, `hackerrank.com/<h>` | `https://www.hackerrank.com/profile/<h>` | Pattern check only |
  | Portfolio and other | `https://` | As entered | ≤ 5 extra links |

- **Ownership:**
  - GitHub ownership is proven by OAuth (no scopes), which stores `platform_user_id`. GitHub handles that are not verified show an "unverified" chip, and their PRs are synced but count toward readiness only once verified (OQ-25).
  - A platform handle can belong to only one active student. If a conflict occurs, it is flagged for admin resolution.
- **Locked fields:** name, roll number, email, campus, batch, section, academic data, admin role, review state and mentor rating are shown read-only, with a "contact your campus admin" hint.
- **Limits:** bio ≤ 600 characters; ≤ 30 skills; ≤ 20 projects; ≤ 50 achievements; ≤ 50 certificates. Rate limit: 30 profile saves per hour.

### 11.3 Student directory and profile view (PROF-06, PRIV-02)

- **Directory** `/app/students`: search by name or skill (trigram); filters for campus (if cross-campus is allowed), batch, track, skills and platforms linked. Cards show name, campus · batch, track, top skills and platform chips. 24 per page.
- **Profile view** (modal or page), with these sections:
  - **Header:** name, campus · year/batch · track, external buttons (GitHub, LinkedIn, LeetCode, Codeforces, CodeChef, GFG, HackerRank, portfolio, and resume if permitted).
  - **About:** bio and skills.
  - **Competitive programming:** a card per platform with stats, tier and last updated (with data-state chips).
  - **Open Source:** total, open, merged and closed counts, top organisations and repositories, a link to the detail page.
  - **Projects:** verified projects only, with live URL, optional repo, tech tags and a team note.
  - **Achievements, hackathons and certificates:** verified only, each with a proof or verification link.
- **Never shown to other students:** email, phone, roll number, academic data, readiness, pending items, notes.

### 11.4 Programming leaderboards (CP-01–08)

- **Layout:**
  - Tabs: **LeetCode (default)** · Codeforces · CodeChef.
  - A scope badge, e.g. "Your cohort: Ghaziabad · 2025–2029 (186 students)".
  - Admins and HQ get scope selectors.
- **Metrics, filters and sorting per platform:**

  | Platform | Default rank metric **[Recommended]** | Other sort options | Columns | Platform filters |
  |---|---|---|---|---|
  | LeetCode | **Problem points** (Easy × 1 + Medium × 2 + Hard × 3), the same weighting readiness uses | Contest rating; total solved; Hard solved | Rank, student, section, solved (E/M/H), points, contest rating, contests, badge, streak*, updated | Min rating; min solved; badge |
  | Codeforces | **Current rating** | Max rating; solved; contests | Rank, student, rating, max, rank title (colour plus text), solved, contests, last contest Δ, updated | Rank title; min rating |
  | CodeChef | **Current rating** | Highest rating; stars; solved | Rank, student, rating, highest, stars (★ plus number), solved*, contests*, updated | Stars; min rating |

  \* Shown only when the data source provides it. Otherwise "Not available".
- **Shared filters:**
  - Name search.
  - Section, within the cohort.
  - "Linked only" or "include not linked". Students who are not linked appear at the bottom as "Not linked" and are not ranked.
  - Data state (exclude stale).
- **Ranking:** competition ranking ("1, 2, 2, 4"). Ties are broken by the secondary metric (LeetCode: contest rating; Codeforces: max rating; CodeChef: highest rating), then by a stable student ID. Rows with NULL metrics are not ranked.
- **Display rules:** ratings from different platforms are never mixed. "Last updated" appears in the header and on each row (relative time, absolute time in a tooltip). Stale (> 72 h) and failed states get icon-and-text chips.
- **Server:** paginated queries (50 per page) on indexed metric columns, within the scope. The current user's own row is pinned at the top ("You: #14 of 186").
- **Exports:** admins and HQ only, with the current filters (EXP-01).

### 11.5 Open Source Tracker (OSS-01–06)

- **Own summary card on `/app/open-source`:**
  - Qualifying PRs: **Total**, **Open**, **Merged** and **Closed (not merged)**.
  - Repositories and organisations contributed to.
  - Last PR date, last synced, data-limitations note.
- **Leaderboard:**
  - Metric selector: Merged (default, CR-07), Total qualifying, Open, Closed-unmerged.
  - Filters: organisation, repository, has-merged, section.
  - Cohort scope for students, campus scope for admins, everything for HQ.
- **Detail page `/app/open-source/[handle]`:**
  - A PR table with state chip, title, `#number`, repository link, organisation link, created, updated, merged or closed dates, and a "counts toward readiness" marker.
  - Grouped counts by organisation and by repository.
  - A 12-month activity chart.
- **Qualifying-PR policy** (versioned; HQ can view and edit; defaults below):
  1. The item is a pull request authored by the student's verified GitHub account (matched by GitHub user ID, so renaming the handle does not break the link).
  2. The repository is public.
  3. **Exclude self-owned repositories:** the owner login equals the student's login.
  4. **Exclude** repositories owned by logins on an HQ-maintained `internal_owner_denylist` (for example, Mirai or classroom organisations). Optionally, also exclude repositories owned by other MSOT students (setting, default **off**).
  5. **Exclude** PRs whose author is a bot (login ends in `[bot]`).
  6. **Exclude** PRs labelled `spam` or `invalid` (case-insensitive).
  7. Optional: only PRs created after the enrolment start date (setting, default off).
  8. Deduplicate by GitHub PR ID.
  9. **External** means rules 3 and 4 pass. **Merged external verified** means merged, external, from a verified account, and not disqualified by an admin. This feeds readiness (§13).
- **Admin override:** campus admins and HQ can disqualify a PR with a reason (for example, a trivial or gamed PR). The action is audited and shown to the student.
- **Limitations notice:** "Counts include public repositories only. Private contributions are not visible to us." `restrictedContributionsCount` appears separately in the contribution counts and is never shown as PR data.

### 11.6 Opportunities portal (OPP-01–06)

- **Student UI:**
  - Tabs: Hackathons · Fellowships · Internships · Jobs · Other.
  - Each card shows: title, organiser, **deadline with a countdown chip** ("Closes in 3 days"), **compensation** ("₹15k–25k / month", "Unpaid", "Not stated"), mode and location, a one-line eligibility summary ("Year 2–3 · B.Tech CSE/IT · Women only · Age ≤ 25"), and a skills chip list.
  - The detail view shows every field, the source attribution ("Source: Adzuna", "Added by Ghaziabad campus team"), last checked, and an **Apply** button to the original URL.
  - Bookmarking is available.
- **Filters:**
  - category;
  - year;
  - campus eligibility (HQ and admins);
  - deadline range;
  - closing soon (≤ 7 days, configurable);
  - age (the student types their own age into the filter; it is **not stored**);
  - gender eligibility (any / women-only / …);
  - paid or unpaid;
  - compensation range;
  - location;
  - mode;
  - skills;
  - degree and branch;
  - experience level;
  - organiser;
  - keyword (full-text search).

  Defaults: status open or upcoming; sorted by deadline ascending.
- **"Matches my profile"** (optional toggle) uses only campus, year, degree and branch from the roster. It never uses gender or age (OPP-04).
- **Lifecycle** (`opportunity.lifecycle` job):
  - `upcoming` before `opens_at`, then `open`;
  - `closing_soon` when the deadline is ≤ N days away;
  - `closed` after the deadline;
  - auto-archived 14 days after the deadline (configurable).
  - Listings without a deadline are flagged for review after 60 days.
- **Admin CRUD:**
  - Campus admins: the form has the campus fixed to their own, can create drafts, publish, archive and delete.
  - HQ: a target picker (one, several or all campuses).
  - Validation: `apply_url` is `https:`; `deadline_at ≥ opens_at`; `comp_min ≤ comp_max`; a currency is required if any amount is set; age range 14–100; category-specific requirements (internships and jobs need mode and compensation status).
- **Imports:** see §6.7 and §12.8. Every imported listing keeps `source_id`, `source_external_id`, attribution text and `last_checked_at`, and can be edited, archived or merged by an admin.
- **Deduplication:**
  1. Exact match: `(source_id, source_external_id)`.
  2. `dedupe_key = sha1(normalize(organiser) | normalize(title) | canonical(apply_url without utm/query noise))`.
  3. Fuzzy match: `pg_trgm similarity(title) > 0.8` with the same organiser and overlapping dates, which is flagged as a possible duplicate in review.

### 11.7 Work items and verification (WORK-01–04, CA-03)

- **Student forms** per kind (§9.6 fields). The live URL is required for projects and the repo URL is optional. Certificates require a verification URL. Hackathon entries take level and result from fixed lists.
- **State machine:**

  ```
  draft → pending (submit)
  pending → verified | rejected (review)
  rejected → pending (edit + resubmit)
  pending → draft (student withdraws)
  verified → correction_pending (student "request correction": creates a new version linked by supersedes_id)
  correction_pending → verified (approve: new version replaces old; old archived) | rejected (old verified version remains)
  any non-verified → deleted (student, soft delete)
  ```

- **Admin queue** `/admin/verification`:
  - Oldest first. Filters: kind, batch, section, student, status, age > N days.
  - Each item shows the submitted fields, proof links (open in a new tab), previous decisions and the student's other items.
  - Review controls:
    - **Projects:** mentor rating 1–5 (rubric tooltip from HQ settings, OQ-13), "live link works" checkbox, "real users confirmed" checkbox.
    - **Hackathons:** confirm level and result.
    - **Certificates:** "verification URL checked".
    - Every decision needs a student-visible reason when rejecting, and takes an optional private note.
  - **Impact preview:** the server runs the scoring engine with this item treated as verified and shows the area and total change, e.g. "Projects & GitHub 9.8 → 12.4 (+2.6); total 58.1 → 60.7 → crosses into 'Almost'".
- **Rules:**
  - A reviewer cannot be the owner of the item.
  - Decisions are recorded with reviewer, time and item version.
  - A decision enqueues a readiness recompute and notifies the student (in-app plus email).

### 11.8 Readiness dashboard (RDY-05)

- **Overview card:**
  - Score out of 100, category chip (Ready, Almost, Needs Work; icon plus text).
  - "Rank #14 of 186 in your cohort".
  - Change since the last snapshot ("+6.2 since 2026-Q3").
- **Breakdown:** seven bars, score against weight. Each expands to show components (for example "CGPA 7.8 → 8.2/10.5 · MST/UT 72% → 3.2/4.5 · 1 active backlog −1 → 10.4/15"), missing items ("No DBMS test yet: 0 of 40 counted"), and the cohort average marker.
- **"Where you can gain the most":** the top 3 areas by `(weight − score) × actionability`. Each has a concrete next step:
  - "Take the DBMS assessment: up to +2.6"
  - "Submit a deployed project for review"
  - "Link Codeforces to count your contest rating"
  - "Get 2 more merged external PRs: +4.0"
  - "Your LeetCode Medium count: 40 more Medium problems reaches full problem marks"

  These come from a rules table in the scoring package.
- **Work summary:** verified, in review, and needs-fixing counts, with links.
- **Test coverage:** each of the 9 assessment types with its latest score, date, or "Not attempted".
- **History:** a snapshot timeline.

### 11.9 Academic records (Super Admin only) (ACAD-01, ACAD-02, HQ-04)

- **Marks grid** `/hq/academics`:
  - Pick a campus, then a batch, then a view: Summary (10th %, 12th %, CGPA, active backlogs, attendance %), Semester *n* SGPA, or MST/UT for a semester.
  - The grid has a sticky roll-number and name column and keyboard navigation (arrows, Enter, Tab).
  - Paste from a spreadsheet is supported.
  - Cell-level validation: percentages 0–100 with 2 decimals; SGPA and CGPA 0–10; backlogs an integer ≥ 0; MST/UT within 0 and `max_score`.
  - Changed cells are highlighted. **Review changes** shows the diff (old → new). **Save** writes everything in one transaction, with re-authentication required, then audits each change and recomputes readiness for the affected students.
- **Bulk import** `/hq/academics/import`: a CSV contract per view (§14.1.3) → dry run → preview → confirm.
- **Audit:** every changed value logs `{student, field, old, new, editor, at, source: grid|import}`. A history drawer on each student shows the changes.
- **Enforcement:**
  - Mutations exist only as HQ-policy actions. No campus-admin action touches these tables.
  - An integration test calls each academic mutation as a campus admin and expects **403**, with no rows changed.
- **Read access:**
  - Students see their own academic data (OQ-11).
  - Campus admins see a summary according to their title (§4.5).

### 11.10 Readiness assessment scores (RDY-02)

- **Entry grid** (`/admin/assessments` for own campus, if OQ-21 allows; `/hq/assessments` for all):
  - Pick a batch, an assessment type and a date, then enter a score for each student (0 to `max_score`).
  - Saving again for the same student, type and date **updates** that entry (DB unique key).
  - Earlier dates are kept as history. The score used is the **latest by `assessed_on`**, and same-day updates replace the entry.
- **Optional source:** an online test attempt from a `counts_for_readiness` paper. This is off by default (CR-14, OQ-20).
- **Assessment types** come from data. HQ can change `max_score` for future entries. Historical entries keep `max_score_at_entry`, so normalised scores stay correct.

### 11.11 Campus Admin Console (CA-01–05)

**Overview `/admin`** (all numbers are scoped to the campus; each tile links to a filtered list):

| Panel | Contents |
|---|---|
| Students | Total, active, inactive, not yet activated (invited) |
| Profile completion | % complete; counts missing each required link (GitHub, LinkedIn, Resume, LeetCode) |
| Readiness | Average score, Ready/Almost/Needs Work counts, split by batch (stacked bar) |
| Coding participation | % linked per platform; top 5 per platform per batch |
| Open source | Totals of open, merged and closed PRs; contributing students; PR disqualifications pending |
| Verification | Pending count, oldest age, items older than 7 days |
| Opportunities and events | Upcoming deadlines (7 days), upcoming events |
| Follow-up list | Students with: incomplete profile, no coding handle, no activity in 30 days, missing mock tests (by type), stale or failed sync, backlog or attendance flags (only where the title permits) |
| Activity | Recent submissions, admin actions and verifications (from the audit log) |

**Student management `/admin/students`:**
- **Table columns:** roll number, name, batch, year, section, profile completion %, coding handles (chips with data state), readiness score and category, work status counts, activation status. Columns can be shown or hidden.
- **Filters:** batch, year, section, track, profile completion (complete/incomplete/missing field X), readiness category, platform linked (per platform), activation status, data state.
- **Actions:**
  - Add a student (form: roll number, name, email, batch, section, phone?, track?).
  - Edit roster fields. Campus cannot be changed; transfers are HQ only.
  - Resend activation.
  - Deactivate or reactivate (reason required).
  - Bulk: send activation emails, export.
- **Student detail tabs:** Profile · Coding · Open Source · Work · Achievements · Certificates · Readiness · Academic summary (read-only, tiered) · Notes (admin-only notes about the student) · Activity. **No academic edit controls are rendered for campus admins, and the server rejects such edits regardless.**

**Team `/admin/team`:** lists the campus admins by title with their last login and last activity. Read-only. Assignments are made only by HQ.

### 11.12 Mirai HQ Console (HQ-01–05)

**Overview `/hq`:**
- A campus selector (All campuses / a specific campus) plus filters for session, year, batch, section, category, platform and date range.
- **Comparison table** (one row per campus):
  - student count; activation % and profile completion %;
  - readiness average and distribution;
  - % linked per platform; median LeetCode problem points; median Codeforces rating;
  - PRs by status and contributing %;
  - verified projects; hackathon points;
  - live opportunities; verification backlog;
  - academic aggregates (average CGPA, % with backlogs; HQ only).
- **Charts:** readiness distribution by campus; trends across quarterly snapshots; platform adoption.
- **Privacy:** comparison views contain aggregates only. Drilling down to individuals happens in student lists, and each drill-down is audited if it includes academic data.

**Admin management `/hq/admins`:**
- **Assign:** choose a campus, then either (a) an existing student of that campus (President or VP) or (b) invite staff by email (Campus Manager, Faculty Coordinator, Other). Choose a title.
- **Constraints:**
  - One active campus-admin grant per user. Assigning someone who already holds a grant at another campus is blocked; HQ must revoke the old grant first.
  - Assigning a student from a different campus is rejected.
- **Change title; revoke** (reason required). On revoke, the student keeps their student account. A staff account is disabled if it holds no other grants.
- All changes need re-authentication and are audited.

**Global controls `/hq/settings`:**
- **Email domains:** student and staff lists with campus hints.
- **Activation policy:** roster required (locked on); allow SSO (OQ-02c).
- **Privacy:** per-field audience within the hard maximums; cross-campus directory toggle; leaderboard student scope (`cohort` default, `campus`, `all`).
- **Scoring:** a link to the readiness configuration; category thresholds.
- **OSS policy:** owner denylist; exclude other students' repositories; enrolment-window toggle.
- **Integrations:** enable or disable each adapter; schedules; staleness thresholds; LeetCode and CodeChef mode (manual or automated, per OQ-06).
- **Rate limits** for the runner and contests.
- **Landing page cards** (the evolution of the legacy `Card` model): text, link, order and image URL. URL only, no upload.
- **Practice promo carousel** (`promo_banner`) and the **What's new** feed (§11.14.1): scheduling windows, ordering, a speaker-consent flag, and CTA URLs restricted to public pages or an allowlisted list of external hosts.
- **Mentor rating rubric** text.

### 11.13 Reports and analytics (RPT-01)

Every report has filters, a chart and a table, and supports CSV and PDF export. Each report follows its viewer's scope: campus admins see their campus only, HQ sees all campuses. The reports:

1. **Campus comparison:** student count, readiness, participation, verification throughput (decisions per week, median time to decide).
2. **Readiness by batch and year, with a quarterly trend** from snapshots.
3. **Profile completion and platform adoption** over time.
4. **LeetCode, Codeforces and CodeChef participation** and rating and problem trends (from `coding_metrics_history`).
5. **Open source:** PRs opened, merged and closed per month; organisations; contributing students.
6. **Verification status** of projects and achievements: pending age buckets, approval rate.
7. **Opportunities:** counts by category, eligibility and deadline status; bookmarks; source mix.
8. **Mock-test coverage:** coverage percentage per assessment type, averages by subject.
9. **Students requiring action:** each with a reason code and a next-step text.

### 11.14 Public Interview Practice (PUB-01, IP-01–11)

#### 11.14.1 Navigation and landing

This section is informed by the owner-supplied InterviewBit `/practice` screenshot (§15.5). The structure is borrowed; visuals and content are original.

**Header (public zone):**
- Left to right: MSOT logo · **Practice** · **Resources ▾** · **Contests** · **Online IDE ▾** · **Free Mock Tests ▾** · **Events** · search icon (opens a command palette over topics, questions, tests and contests).
- Right side: **Student Sign In** (outlined) and a primary **MSOT Student Portal** button. The reference's upsell CTA has no equivalent here; our CTA goes to `/app`, or to `/login` when signed out.
- Dropdown contents:

  | Menu | Items |
  |---|---|
  | Resources ▾ | Topics, Diagrams, Roadmaps, Interview question sets, Cheat sheets |
  | Online IDE ▾ | One entry per language → `/ide/[language]` |
  | Free Mock Tests ▾ | One entry per category |

- The current section is highlighted with a pill background.
- Mobile: a hamburger drawer with the same items in accordions.

**Practice landing (`/practice`), main column, top to bottom:**

1. **Page heading:** a single `h1`, e.g. "Learn and practise coding for free".
2. **Promo carousel:** HQ-managed `promo_banner` rows advertising public webinars, programmes and contests. Each slide shows title, optional speaker (with consent), date and time chips, an optional badge (e.g. "Certificate included") and a CTA button that links to an intentionally public page.
   - Images are referenced by URL only.
   - Accessibility (WCAG 2.2.2):
     - visible pause/play and previous/next buttons;
     - dots as labelled buttons;
     - auto-advance no faster than every 7 s, pausing on hover and focus;
     - no auto-advance under `prefers-reduced-motion`.
3. **Popular tracks:** a horizontally scrollable row of cards. Each card has an original icon, a track name and a **live count of published problems** (e.g. "128 problems"), computed and cached, then revalidated on publish. The tracks are Programming/DSA, CS Fundamentals, System Design, Databases, Aptitude & Puzzles, Web Development and AI/ML.
4. **Fast-track by language:** cards for C, C++, Java, Python and JavaScript, each with a problem count. C#, Go and others can be added as data without code changes.
5. **Additions of our own:** a "Free mock tests" strip (next 3 tests), "Upcoming contests" and "Roadmaps".

**Right rail (stacks below the main column under 1024 px):**

- **Your progress:** a ring with Solved, Attempted and Accuracy.
  - It **works without signing in**, using `localStorage` (CR-17). The reference locks this behind sign-in.
  - Signed-in students see their server progress, with a one-time "merge your local progress" prompt.
- **Leaderboard** (CR-17, OQ-27):
  - Anonymous visitors see either "Top contest performers", using **opt-in display names** from public contests, or nothing.
  - Verified students see a **cohort practice leaderboard** (practice points, own row pinned).
  - **Real student names never appear on a public page.** A locked state uses placeholder skeletons, never blurred real rows.
- **What's new:** a `whats_new_item` feed (new topics, contests, features) plus an optional weekly practice plan (`roadmap_step.week`, shown as collapsible "Week 1", "Week 2" panels).

**Personalisation on cached pages:**
- The landing page and topic pages are statically generated or cached. Personal widgets are **client islands** that call `GET /api/v1/me/practice-summary` with credentials. That endpoint responds with `Cache-Control: private, no-store`.
- The cached HTML therefore never contains user or student data. An automated check (AC-PUB-08) enforces this.

**Practice points** (signed-in students only; configurable):
- Solved Easy = 10, Medium = 20, Hard = 40; MCQ sets = 1 per correct answer, counted once.
- Points are for engagement only. They are **not** an input to readiness.

#### 11.14.2 Catalogue (IP-01)

| Category | Topics (minimum) |
|---|---|
| DSA | Complexity analysis; arrays; strings; hashing; linked lists; stacks; queues; recursion; backtracking; sorting and searching; trees; BST; heaps; graphs; greedy; dynamic programming; bit manipulation |
| Languages | C, C++, Java, Python, JavaScript/TypeScript (fundamentals, OOP features, memory model, standard library, common interview pitfalls). C# and Go are later additions, as data only. |
| Web | HTML, CSS, JavaScript, TypeScript, React, Node.js, REST APIs, authentication, browser fundamentals |
| Databases | SQL (joins, aggregation, window functions), relational modelling and normalisation, indexing, transactions, MongoDB fundamentals |
| CS fundamentals | OOP, DBMS, Operating Systems (processes, threads, scheduling, memory, deadlocks), Computer Networks (OSI and TCP/IP, HTTP, DNS, TCP vs UDP), software engineering |
| Backend and full-stack | Server architecture, caching, queues, databases at scale, deployment basics, observability |
| System Design | Fundamentals, components (load balancer, cache, CDN, DB replication and sharding, queues), scalability, reliability, trade-offs, student-level case studies (URL shortener, chat, feed, rate limiter) |
| Aptitude & Puzzles | Quantitative, logical reasoning, verbal and communication, interview soft skills, **logic and interview puzzles** (the reference has a dedicated Puzzle track) |
| AI/ML and Data Science | Python for data (NumPy, pandas), statistics and probability basics, ML fundamentals, model evaluation (the reference has a Data Science track). Lower launch priority than the other tracks. |
| Roadmaps | Frontend, Backend, Full-stack, Software Engineer (general), AI/ML |

**Content targets for launch** (recommended; the owner confirms them in OQ-09):
- ≥ 17 DSA topic pages, each with ≥ 10 questions (at least 5 of them coding);
- 4 CS-fundamentals tracks, each with ≥ 40 MCQs;
- 3 aptitude sets of 50;
- ≥ 6 timed mock tests;
- ≥ 15 diagrams;
- 5 roadmaps.

#### 11.14.3 Topic page (IP-02)

The page has these parts:
- breadcrumb;
- title, difficulty and tags;
- reading time;
- concise explanation;
- examples with code tabs per language;
- diagrams (inline);
- "Key points" box;
- practice question list (with filters);
- related topics;
- external resources (attributed).

Hints and editorials sit inside collapsible sections, revealed progressively.

#### 11.14.4 Question bank (IP-03, IP-04)

- **List filters:** topic, difficulty, type (coding/MCQ/short answer), language (coding), status (local or server progress), company tags (only if licensed).
- **Coding question page:**
  - Statement, constraints, I/O format and samples.
  - An editor panel (§11.15) with **Run** (samples plus custom input) and **Submit** (hidden tests, Phase 5b).
  - Hints (stepwise) and editorial (revealed after an attempt or by choice).
  - The reference solution is shown only if `editorial_public`.
- **MCQ and short answer:** the answer is checked on the server, then an explanation appears. The answer key is never in the page payload.
- **Grading:** checkers are `exact`, `trimmed` (ignore trailing whitespace), `token` (whitespace-insensitive) and `float_eps`.

#### 11.14.5 Mock tests (IP-07)

| Feature | Behaviour |
|---|---|
| Catalogue | Topic-wise, full-length, DSA, aptitude, CS fundamentals (OS, DBMS, CN, OOP) and system design tests. Each shows duration, number of questions and mode. |
| Practice mode | No timer. Immediate feedback per question. Retry allowed. |
| Timed mode | Server-authoritative `deadline_at`. The client timer is for display only. Auto-submits at the deadline (server-side finalisation is triggered on the next request, or by a job). |
| Runner UI | Question palette (answered, unanswered, marked for review), next and previous, mark for review, clear response, section tabs, a submit confirmation dialog listing unanswered and marked counts |
| Autosave | Each answer change is PATCHed (debounced at 1 s). Survives a reload while the token is valid. |
| Results | Score, accuracy, time taken, correct, incorrect and unattempted counts, a per-topic strengths and weaknesses bar, per-question review with explanations, suggested topics to revise |
| Anonymous | Works fully without login. The result is viewable with the attempt token for 7 days. Rows are purged after 30 days. "Save as PDF" uses the browser's print stylesheet, so no server file is created (OQ-10). |
| Signed-in student | History at `/app/practice` (attempts, trends). Optionally linked to readiness only for `counts_for_readiness` papers (CR-14). |
| Integrity | Questions are shuffled per attempt (if enabled). One active attempt per token per paper. Rate limit: 10 attempts per hour per IP. |

#### 11.14.6 Diagrams (IP-08)

- **Kinds:**
  - **Mermaid** (flow, sequence, ER, state), for OS, CN, DBMS and system design.
  - **SVG text**, sanitised, for custom illustrations.
  - **Interactive components** for DSA. For example: an array or pointer stepper, a linked-list visualiser, a tree or BST insert and delete animator, a graph BFS/DFS stepper, a heap sift visualiser, a DP table filler, CPU-scheduling Gantt charts, TCP handshake and HTTP request flow.
- **Accessibility:**
  - Every diagram has `alt_text` and a long text description (`<details>`).
  - Interactive diagrams have keyboard controls (Step, Play/Pause, Reset), respect reduced motion, and announce state through `aria-live`.
- **Authoring:** in the CMS, an editor writes the source with a live preview. Interactive diagrams are code components registered under a `component_key`, configured with JSON (for example, the initial array).

#### 11.14.7 Contests (IP-09)

- **Listing** has three groups (upcoming, live, past). Each contest shows start and end in IST and the visitor's local time, duration, number of problems and rules.
- **Join:**
  - A display name (3–24 characters, filtered for profanity, unique within the contest) creates a participant token cookie.
  - A verified student can join with their account and opt in to show their real name.
  - Anonymous participation is never blocked.
- **Arena:** problem tabs, timer, the editor (Phase 5b judge), and a submission list with verdicts.
- **Scoring:**

  | Format | Rank by | Penalty | Tie-break |
  |---|---|---|---|
  | **ICPC-style** (default) | Problems solved | Penalty time = minutes to each AC + 20 min per earlier wrong submission on solved problems | Earliest time of last AC |
  | **Points** | Total points | — | Lower total time, then earliest last improvement |

- **Abuse controls:**
  - 1 submission per 30 s per participant per problem; at most 50 submissions per participant per contest.
  - Turnstile when joining anonymously.
  - Leaderboard freeze in the last N minutes (optional).
  - Admin moderation: rename or hide a participant.
- **Leaderboard:** public, showing display names only (or a real name if opted in). No student data is linked.
- **MCQ-style quiz contests** can run in Phase 5a, before the judge exists.

#### 11.14.8 Content management (IP-10)

- **`/hq/content`:** CRUD for categories, topics, questions (with test cases, options and keys), test papers, diagrams, contests, roadmaps and resources.
- **Workflow:** draft → in review (optional second reviewer) → published. Every save creates a `content_version`. Rollback is available. Each item records a `licence` and a `source_note`.
- **Bulk import** of question sets from YAML or JSON (validated by Zod). `content/` in the repo seeds the initial set.
- **Access:** Super Admin, or the optional `content_editor` role. Neither path exposes student data.

### 11.15 Online IDE and code runner (IP-05, IP-06)

**Phase 5a: in-browser execution (MVP, no server risk)**
- **JavaScript and TypeScript:** run in a dedicated Web Worker inside a sandboxed iframe (`sandbox="allow-scripts"`, separate origin or `srcdoc`). TypeScript is transpiled in the browser (esbuild-wasm or sucrase). A wall-clock kill switch terminates the worker after 5 s, and output is capped at 64 KB.
- **Python:** Pyodide (self-hosted assets) in a Web Worker, with the same kill switch and caps.
- **Supports:** the standalone IDE, **Run** on sample tests and custom input, and grading of sample tests on the client for practice.
- **Limits:** it **cannot** keep hidden tests secret, so authoritative "Submit" and contests wait for Phase 5b.

**Phase 5b: server judge (self-hosted Judge0 CE ≥ 1.13.1)**
- **Languages at launch:** C (GCC), C++ (G++, C++17/20), Java (OpenJDK), Python 3, JavaScript (Node.js). Final list per OQ-08.
- **Per-run limits:**

  | Limit | Value |
  |---|---|
  | CPU time | 2 s by default; per question `time_limit_ms` up to 5 s |
  | Wall time | 3 × CPU |
  | Memory | 256 MB |
  | Processes and threads | ≤ 64 |
  | Source | ≤ 64 KB |
  | stdin | ≤ 64 KB |
  | Output | ≤ 64 KB |
  | Network | **disabled** (`enable_network=false`; the instance-level allow-network setting is off) |

- **Gateway** (`/api/v1/runner/*` in the web app):
  1. Validate the language whitelist and sizes.
  2. Apply rate limits:
     - anonymous: 10 runs per minute and 200 per day per IP;
     - signed in: 30 per minute and 1,000 per day;
     - a global concurrency cap (e.g. 8);
     - Turnstile once a threshold is exceeded.
  3. Submit with **fixed** limits. The gateway strips any user-supplied compiler or command-line options.
  4. For Submit, the gateway fetches the hidden tests from the DB and sends them as a batch.
  5. It aggregates verdicts on the server and returns per-test results for samples and only pass/fail plus a count for hidden tests.
- **Runner host isolation:**
  - A dedicated VM, so no co-location with the app or DB.
  - Private network. A firewall allows inbound traffic only from the app hosts and **denies all egress**.
  - Judge0 is protected by `AUTHN_TOKEN`.
  - No app secrets on the box.
  - Patched monthly, with the OS image rebuilt from `infra/runner`.
  - Monitored for CPU and queue depth.
  - Judge0 needs privileged containers for isolate, which is why it must live alone on that VM.
- **Abuse tests in CI or staging:** fork bomb, infinite loop, memory blow-up, file writes outside the box, network connect attempts, very large output. Each must be contained (§17).
- **Fallback if no budget or host:** stay on 5a. Coding questions run against samples in the browser, there is no hidden-test Submit, and contests are MCQ or quiz only. Everything else in Practice ships unchanged.
- **Snippet sharing:** later phase and off by default. Signed-in only, unlisted IDs, text only, 90-day retention, a report-abuse link.

### 11.16 Events, clubs and other retained modules

- **Events:** campus-scoped CRUD (campus admins); global events (HQ). Fields per §9.7. Members see events for their own campus plus global ones. Events with `visibility = public` may appear on the landing page; they contain no student data.
- **Clubs:** campus-scoped CRUD. Students can join or leave. The club page lists the lead and members to members only.
- **Blogs and newsletters:** legacy modules outside the master prompt. Parked behind OQ-19. If kept, they come back as member-only (or public for HQ-approved posts), with markdown sanitised and no image uploads.
- **Notifications:** in-app plus email for verification decisions, correction outcomes, admin assignment, academic updates published (optional), and opportunity deadlines for bookmarked items (opt-in).

---

## 12. External integration feasibility matrix

> All facts below were checked on 2026-11-27 (Appendix A). **"Verify in Phase 0"** marks details that the Phase 0 spikes must confirm with real calls before any build depends on them.

### 12.1 Summary matrix

| Platform | Official API? | Auth | Limits | Fields we need → availability | Terms and risk | **Plan** |
|---|---|---|---|---|---|---|
| **GitHub** | **Yes**: REST and GraphQL | Server-side GitHub App installation token or fine-grained token (public read). Student identity via OAuth with **no scopes**. | REST search: **30 requests per minute** (authenticated), **≤ 1,000 results per search**. GraphQL uses a points-based budget. | PRs by author with state, merged, dates, repo and owner (type user or org): **available**. Yearly contributions (`contributionsCollection`): **available**; private contributions only as a restricted count. | Low. Documented API. Issue and PR search moved to the *advanced search* syntax during 2025, so queries must use explicit `AND`/`OR`. Semantic and hybrid modes went GA in April 2026 (not needed). | **Automated** sync (§12.2) |
| **Codeforces** | **Yes**: `codeforces.com/api` | None for public methods | **1 request per 2 s** (global); "Call limit exceeded" otherwise. Community reports of occasional 503s and Cloudflare challenges. | `user.info` (multiple handles separated by `;`): rating, maxRating, rank, maxRank. `user.rating`: contest history and count. `user.status`: submissions, from which unique accepted problems give a solved count. | Low. Public API. | **Automated** (§12.3) |
| **LeetCode** | **No** public API. The site uses an **undocumented** GraphQL endpoint, and community wrappers reverse-engineer it. | — | Undocumented | Solved E/M/H, contest rating and ranking, attended contests, badges and submission calendar are exposed through undocumented fields. **No stability guarantee.** | **High.** LeetCode's Terms prohibit crawling, scraping and reverse engineering. | **Default: manual + admin-verified** (§12.4). An automated adapter exists behind a feature flag, **off**, and is enabled only by written owner decision (OQ-06): ideally LeetCode's permission, otherwise documented acceptance of the risk. |
| **CodeChef** | **No public API.** The former `api.codechef.com` is deprecated or restricted, and access is reportedly granted on request by email. | — | — | Rating, highest rating, stars, solved, contests: only via profile pages or a granted API | **Medium–high** without permission | **Default: manual + admin-verified.** HQ **emails CodeChef to request API access** (owner action). The adapter is built if granted. |
| **GeeksforGeeks** | **No** official profile API. Community scrapers only. | — | — | Problems solved (needed for 0.5 points each) | Medium | **Link-only + manual solved count** (admin-verified) |
| **HackerRank** | Official API is for **HackerRank for Work** (hiring), not public profiles | — | — | — | — | **Link-only** (not used in scoring) |
| **Opportunities: jobs and internships** | **Adzuna API**: official, free key, India supported | App ID and key | Quotas on the developer portal (verify in Phase 0) | Title, company, location, salary range, description snippet, redirect URL, created date | Must label listings **"Jobs by Adzuna"**. Contacting listed third parties is prohibited. Terms can change. | **Automated import into the review queue** with attribution |
| **Opportunities: company ATS boards** | Greenhouse Job Board API and Lever Postings API are public, per-company endpoints (**verify in Phase 0**) | None (public boards) | Reasonable use | Postings for companies HQ chooses to follow | Low (public boards for each company) | **Curated list** of companies → review queue |
| **Opportunities: hackathons** | Devpost: **no documented public API** (the site uses an internal JSON endpoint). MLH, Devfolio, Unstop: **no public API found**. Hackalist: community public JSON (may be stale). | — | — | Event name, dates, URL, location, prizes | Scraping risk; data may be stale | **Manual entry by default**, plus RSS or partner feeds where a source offers them. Hackalist as an optional low-trust feed that requires review. Ask Devfolio and Unstop for partner feeds (OQ-07). |
| **Opportunities: fellowships and programmes** | Mostly no APIs | — | — | — | — | **Manual entry** by HQ and campus admins, plus RSS where available |
| **Code execution** | Judge0 CE (self-hosted, isolate sandbox). Piston (self-hosted, isolate). | Runner token | Our own limits | — | Judge0 had **critical sandbox-escape CVEs in 2024** (CVE-2024-28185, -28189, -29021), all **fixed in 1.13.1**. It needs privileged containers, and its default config enabled networking. Piston's public emkc API is capacity-limited (unlimited keys revoked January 2025), so it is not for production. | **5a in-browser; 5b self-hosted Judge0 ≥ 1.13.1** on an isolated VM (§11.15) |

### 12.2 GitHub adapter

1. **Identity:** the student links GitHub through OAuth (no scopes). We store `platform_user_id` (numeric) and the login. A rename is detected by matching the user ID, and the login is updated.
2. **PR discovery:** the primary path is a GraphQL search (`type: ISSUE`, query `is:pr author:<login>`) returning `PullRequest` nodes: `databaseId, number, title, url, state, merged, mergedAt, closedAt, createdAt, updatedAt, isDraft, labels, repository { databaseId, nameWithOwner, isPrivate, isFork, owner { __typename login databaseId url } }`. The fallback is REST `GET /search/issues?q=is:pr+author:<login>`.
   - **Pagination:** 100 per page. The **1,000-result cap** is handled by splitting on date windows (`created:YYYY-MM-DD..YYYY-MM-DD`) when `issueCount > 1000`.
   - **Incremental:** `updated:>=<last_success - 1 day>`.
3. **Contributions:** `user(login){ contributionsCollection(from, to){ contributionCalendar{ totalContributions } restrictedContributionsCount } }` for the rolling 365 days.
4. **Budget:** at 1,000 students, a nightly incremental sync needs about 1,000 to 2,000 search calls. The search limit of 30 per minute is respected by a token-bucket limiter (1 call per 2.2 s), so a full pass takes about 60–75 min, staggered through the night. Actual GraphQL point costs are measured in Phase 0.
5. **Classification:** apply the versioned OSS policy (§11.5), then upsert `gh_pull_request` (dedup by `github_id`) and recompute `oss_metrics_current`.
6. **Errors:**

   | Response | Handling |
   |---|---|
   | 404 or user not found | `not_found` (prompt the student) |
   | 403 or secondary rate limit | Honour `retry-after` and back off |
   | 5xx | Retry |
   | Any failure | Keep the last good data and mark it `stale` past the threshold |

### 12.3 Codeforces adapter

1. **Batch `user.info`:** one call with every linked handle (`;`-separated, chunked by URL length). Updates rating, maxRating, rank and maxRank, and marks invalid handles `not_found`.
2. **Per handle, ≤ 1 request per 2 s through a global limiter:**
   - `user.rating` → contest count and last rating change.
   - `user.status?from=1&count=N`, paging until the last seen submission ID → solved = unique `(contestId, index)` with verdict `OK`.
3. **Cadence:** every 12 h. At 500 handles × 2 calls × 2 s, a full pass takes about 35 min.
4. **Cloudflare challenge or 503:** retry with backoff, then mark `fetch_failed` and keep the previous data.

### 12.4 LeetCode and CodeChef: manual-verified mode (default)

- **Student flow:** "Update LeetCode stats" → enter solved Easy, Medium and Hard, contest rating (optional), contests attended (optional) and badge (optional). This creates a `manual_stat_submission` with status `manual_pending`, and the pending values are shown to the student as **"Self-reported, awaiting verification"**.
- **Admin flow:** the verification queue shows an item of kind "platform stats" with a one-click link to the public profile. The admin checks the numbers and then verifies or rejects them. Verified values go to `coding_metrics_current` with `source=manual, verified_by, as_of`.
- **Unavailable fields:** streak, calendar and global rank show **"Not available"**.
- **Reminders:** the student is prompted monthly ("Your LeetCode stats were last verified 34 days ago"). Stale is defined as > 45 days for manual sources.
- **Automated mode (only if OQ-06 approves):**
  - Adapter `leetcode.unofficial` queries the student's own public profile at low frequency (once a day per student, concurrency 1, with a polite User-Agent naming the service generically).
  - Contract tests detect schema changes and fall back to manual automatically.
  - The same structure applies to `codechef.api`, if access is granted.

### 12.5 GeeksforGeeks and HackerRank

- **GFG:** link only, plus a manual "problems solved" self-report with admin verification (feeds DSA points at 0.5 each).
- **HackerRank:** link only.

### 12.6 Data-state semantics (all platforms)

| State | Meaning | UI |
|---|---|---|
| `not_linked` | The student has no handle | "Not linked" (grey, link icon) |
| `pending_first_sync` | Linked, never fetched | "Syncing…" |
| `ok` | Last fetch succeeded within the staleness threshold | Values + "Updated 3 h ago" |
| `stale` | Last success is older than the threshold (API: 72 h; manual: 45 days) | Values + ⚠ "Stale: updated 5 days ago" |
| `fetch_failed` | The latest attempt failed (with a reason) | Last good values (if any) + ⚠ "Couldn't refresh" |
| `not_found` | The handle does not exist on the platform | ✖ "Profile not found: check your handle" |
| `private` | The profile or data is private | "Private on platform" |
| `not_available` | The platform or mode cannot provide this field | "Not available" per field (NULL, never 0) |
| `manual_pending` | Self-reported, awaiting verification | "Self-reported · pending" (does not count for scoring) |
| `manual_verified` | Verified by an admin | Values + "Verified by campus team on 12 Nov" |

A **zero** value is shown only when the source affirmatively reports zero.

### 12.7 Handle changes and platform changes

- **A student changes a handle:**
  - The old `external_account` is set `active=false`.
  - Metrics for the old handle are archived to history.
  - A new account is created and synced.
  - For GitHub, the account is matched by user ID, so a pure rename keeps all data.
- **A student deletes a handle:** the state becomes `not_linked`, and scores that depend on it drop to 0 on the next recompute, with the missing reason shown.
- **The platform changes its API:**
  - Adapters have **contract tests** against recorded fixtures plus a daily live canary job (one known public profile).
  - When the canary fails, the adapter is set `degraded`, the last good data is kept, and HQ is alerted.
  - Manual mode can be switched on through settings, with no deployment.

### 12.8 Adapter interface

```ts
interface PlatformAdapter<TMetrics> {
  platform: Platform;
  mode: 'api' | 'manual' | 'unofficial';
  validateHandle(input: string): { handle: string; url: string } | ValidationError;
  fetch(handle: string, ctx: { since?: Date; signal: AbortSignal }): Promise<AdapterResult<TMetrics>>;
}
type AdapterResult<T> =
  | { ok: true; data: Partial<T>; availability: Record<keyof T, 'ok' | 'not_available' | 'private'>; fetchedAt: Date }
  | { ok: false; error: 'not_found' | 'rate_limited' | 'upstream_error' | 'blocked' | 'schema_changed'; retryAfter?: number };

interface OpportunitySourceAdapter {
  key: string; attribution: string; termsUrl: string;
  fetchCandidates(ctx): AsyncIterable<NormalizedCandidate>;   // never auto-publishes unless source.auto_publish
}
```

Every adapter shares one HTTP client with:
- a per-host token bucket;
- a 10 s timeout;
- 3 retries with jitter;
- a generic User-Agent (e.g. `CampusMSOT-Sync/1.0`);
- response size caps;
- structured logging (no tokens in logs).

---

## 13. Readiness scoring and quarterly snapshots

### 13.1 Engine principles

- **One implementation:** a pure function in `packages/core/scoring`. It is used by the recompute job, the verification impact preview, the HQ config preview and tests. The UI never computes scores itself.
- **Deterministic:** it takes `(inputs: ScoringInputs, config: ScoringConfig) → ScoreResult`. It does not read the clock; the "as of" date is an input.
- **Arithmetic:** calculations use **integer tenths** (or a decimal library) to avoid floating-point drift.
  - Each area is rounded **half-up to 1 decimal**.
  - **Total = the sum of the rounded areas.**
  - The category is assigned from the total.
- **Explainable:** `ScoreResult.explanation` lists each component's raw input, normalised value, marks earned, maximum marks, the reason for any missing value, and the next-step suggestions.
- **Verified-only inputs:**

  | Input | What counts |
  |---|---|
  | Work items | `status = 'verified'` only |
  | Platform stats | `source = api` with state `ok` or `stale` (still the last true value), or `manual_verified`. `manual_pending` counts as 0. |
  | PRs | `qualifying AND merged AND external AND account verified AND not disqualified` |
  | Academic and assessment data | Officially entered records only |

### 13.2 Default configuration v1

```jsonc
{
  "weights": { "academics": 15, "dsa": 20, "projectsGithub": 20, "csFundamentals": 15,
               "openSource": 10, "hackathons": 10, "communicationAptitude": 10 },   // must sum to 100
  "academics": { "cgpaShare": 0.70, "mstUtShare": 0.30, "cgpaMax": 10,
                 "year1NoCgpaUsesMstUtFully": true, "backlogPenaltyPerBacklog": 1,
                 "mstUtWindow": "current_session" },
  "dsa": { "problemShare": 0.50, "ratingShare": 0.30, "mockShare": 0.20,
           "points": { "easy": 1, "medium": 2, "hard": 3, "gfg": 0.5 }, "fullPoints": 400,
           "ratingBands": { "leetcode": [1500, 1850], "codeforces": [800, 1600], "codechef": [1000, 1800] },
           "ratingField": "current",            // "current" | "max"
           "mockAssessment": "dsa" },
  "projectsGithub": { "projectsShare": 0.70, "githubShare": 0.30, "bestN": 3,
                      "perProject": { "mentorRating": 0.70, "liveLink": 0.15, "realUsers": 0.15 },
                      "mentorRatingMax": 5, "contributionsForFull": 300, "contributionsWindowDays": 365 },
  "csFundamentals": { "coreShare": 0.70, "systemDesignShare": 0.30,
                      "core": ["os", "dbms", "cn", "oop"], "systemDesign": "system_design" },
  "openSource": { "mergedExternalPrsForFull": 5,
                  "programFullMarks": ["gsoc", "lfx", "outreachy", "mlh_fellowship"] },
  "hackathons": { "levels": { "college": 1, "state": 2, "national": 3, "international": 4 },
                  "results": { "participant": 1, "finalist": 2, "winner": 3 }, "pointsForFull": 12 },
  "communicationAptitude": { "aptitude": 0.40, "mockInterview": 0.40, "groupDiscussion": 0.20 },
  "assessmentMax": { "aptitude": 50, "mock_interview": 10, "group_discussion": 10, "dsa": 100,
                     "os": 40, "dbms": 40, "cn": 40, "oop": 40, "system_design": 10 },
  "thresholds": { "ready": 70, "almost": 50 },
  "staleness": { "apiHours": 72, "manualDays": 45 }
}
```

**Validation** (a Zod schema, enforced on save):
- The weights total exactly 100. The UI shows a running total and blocks saving until it reaches 100.
- Every set of shares within an area sums to 1.00 (within ±0.0001).
- In every band, low < high.
- `ready > almost`, and both lie in [0, 100].
- Every maximum is > 0.

### 13.3 Formulas

Notation:
- `clamp01(x) = min(1, max(0, x))`
- `latest(t)` = the latest valid assessment score of type `t`, divided by its `max_score_at_entry`, or **missing → 0**
- `W.area` = the area's weight

| Area | Formula (defaults) | Missing-data behaviour |
|---|---|---|
| **Academics (15)** | `cg = clamp01(CGPA/10)`. `mu = mean over MST/UT records in window of (score/max)`. If **Year 1 and CGPA is NULL**: `raw = W × mu`. Otherwise: `raw = W × (0.70·cg + 0.30·mu)`. Then `score = max(0, raw − 1 × active_backlogs)`. | A missing CGPA (Year ≥ 2) → `cg = 0` with the note "CGPA not entered". No MST/UT → `mu = 0` with the note "No MST/UT records". |
| **DSA / Competitive Coding (20)** | `pts = 1·E + 2·M + 3·H` (LeetCode, verified) `+ 0.5·GFG solved` (verified). `prob = clamp01(pts/400)`. `rate = max over platforms p of clamp01((rating_p − lo_p)/(hi_p − lo_p))`. `mock = latest(dsa)`. `score = W × (0.50·prob + 0.30·rate + 0.20·mock)`. | An unlinked or unverified platform contributes 0. The best platform wins. No DSA test → 0 with the note "Take the DSA assessment". |
| **Projects & GitHub (20)** | For each verified project: `p = 0.70·(rating/5) + 0.15·[live_link_ok] + 0.15·[real_users_confirmed]`. `proj = (sum of best 3 p) / 3`. `gh = clamp01(contributions_365d / 300)`. `score = W × (0.70·proj + 0.30·gh)`. | Fewer than 3 projects → the empty slots count as 0. GitHub not linked or unverified → `gh = 0`. |
| **CS Fundamentals + System Design (15)** | `core = mean(latest(os), latest(dbms), latest(cn), latest(oop))`, with missing = 0 inside the mean. `sd = latest(system_design)`. `score = W × (0.70·core + 0.30·sd)`. | Each missing test is listed separately. |
| **Open Source (10)** | If a verified `oss_program` is in `programFullMarks`: `os = 1`. Otherwise `os = clamp01(merged_external_verified / 5)`. `score = W × os`. | GitHub not linked → 0 with the note "Link GitHub". |
| **Hackathons (10)** | `pts = Σ level × result` over verified hackathon entries. `score = W × clamp01(pts/12)`. | None → 0. |
| **Communication & Aptitude (10)** | `score = W × (0.40·latest(aptitude) + 0.40·latest(mock_interview) + 0.20·latest(group_discussion))` | Each missing test is listed separately. |

**Category:** `total ≥ 70` → Ready; `total ≥ 50` → Almost; otherwise Needs Work. Totals have one decimal, so "50 to 69.9" is exact.

**Worked example** (golden test `RDY-GOLD-01`). Student in Year 2:

| Area | Inputs | Calculation | Score |
|---|---|---|---|
| Academics | CGPA 8.0; MST/UT average 75%; 1 backlog | 15 × (0.7·0.8 + 0.3·0.75) = 15 × 0.785 = 11.775, minus 1 = 10.775 | **10.8** |
| DSA | LeetCode E120, M80, H10 → 310 points; LeetCode rating 1620; Codeforces 1100; DSA test 64/100 | prob 310/400 = 0.775; rate max(LC (1620−1500)/350 = 0.343, CF (1100−800)/800 = 0.375) = 0.375; 20 × (0.3875 + 0.1125 + 0.128) = 20 × 0.628 | **12.6** |
| Projects & GitHub | Projects rated 4/5 (live, users) → 0.86; 3/5 (live) → 0.57; no third; 180 contributions | proj = (0.86 + 0.57 + 0)/3 = 0.4767; gh = 0.6; 20 × (0.3337 + 0.18) | **10.3** |
| CS Fundamentals | OS 30/40, DBMS 28/40, CN missing, OOP 34/40, SD 6/10 | core = (0.75 + 0.70 + 0 + 0.85)/4 = 0.575; 15 × (0.4025 + 0.18) = 8.7375 | **8.7** |
| Open Source | 2 merged external PRs | 10 × 0.4 | **4.0** |
| Hackathons | National finalist (3 × 2 = 6) + college winner (1 × 3 = 3) = 9 | 10 × 0.75 | **7.5** |
| Communication & Aptitude | Aptitude 38/50, mock interview 7/10, GD 8/10 | 10 × (0.304 + 0.28 + 0.16) | **7.4** |
| **Total** | | | **61.3 → Almost** |

The golden-test suite must cover:
- Year 1 with no CGPA;
- backlog floor at 0;
- every missing input;
- the GSoC override;
- weight changes;
- boundary totals 49.9, 50.0, 69.9 and 70.0;
- rounding half-up.

### 13.4 Ranks

- **Order:** competition ranking on `total DESC`. Equal totals share a rank.
- **Populations:** active students only, computed with window functions:
  - `batch_rank` and `batch_size` within campus + batch;
  - `campus_rank` and `campus_size` within the campus;
  - `msot_rank` and `msot_size` across all campuses (plus `msot_year_rank` within the same year of study, for HQ comparisons).
- **Visibility:**
  - Students see `batch_rank` of `batch_size` and the cohort average.
  - Campus admins see batch and campus ranks.
  - HQ sees everything.
  - `msot_rank` is never sent to student DTOs unless the HQ setting is enabled.

### 13.5 Recompute strategy

- **Event-driven:** any change to an input (verification, assessment, academics, platform sync, PR classification) enqueues `readiness.recompute.student` (debounced 60 s, singleton per student).
- **Short-circuit:** the job computes an `input_hash`. If it is unchanged and the config version is unchanged, the job ends without writing.
- **Nightly full recompute:** also catches time-dependent effects (the rolling 365-day contributions window, staleness).
- **Ranks:** recomputed in one SQL statement after recompute batches, debounced by 5 min.
- **Config activation:** a new version → `readiness.recompute.all` → ranks. During the run, the dashboard shows "Scores updating…".

### 13.6 Configuration management UI (`/hq/readiness/config`)

- **List:** versions with status, author, activation date and note.
- **Editing:** "Duplicate as draft" opens a form editor with weight sliders and inputs, a running total, sub-share editors, rating bands, assessment maxima and thresholds. Zod validation errors appear inline.
- **Preview:** runs the engine over a sample (or all students, as a background job) and shows a distribution and category changes ("212 unchanged, 31 Almost→Ready, 4 Ready→Almost").
- **Activate:** requires re-authentication and is audited. Old versions are retired and kept for the record.

### 13.7 Quarterly snapshots

- **Create:** HQ enters a label (`YYYY-Q[1-4]`, unique) and an optional note. The job:
  1. Runs `recompute.all` with the active config.
  2. In one `REPEATABLE READ` transaction, copies every active student's current scores, category, ranks, sizes, campus, batch and section into `readiness_snapshot_row`, with `config_version_id`.
  3. Marks the snapshot complete.
- Snapshots are **immutable**. A wrong snapshot can be hidden by HQ (audited), not edited.
- **Schedule:** a reminder appears in `/hq` at quarter end (31 Mar, 30 Jun, 30 Sep, 31 Dec). Snapshots are taken manually by default; automatic creation is an option (OQ-14).
- **Student view:** change since the previous snapshot (total and per area) and a timeline. Cohort context only.
- **HQ view:** browse a snapshot, compare two snapshots by campus, batch or category (movement matrix), and export CSV or PDF.

---

## 14. CSV import, filtered CSV/PDF export and audit logging

### 14.1 Imports

#### 14.1.1 Common pipeline

1. **Upload:** UTF-8 CSV, ≤ 2 MB and ≤ 5,000 rows. The file is parsed **in memory**. Only its SHA-256 hash and the parsed rows are kept, never the file.
2. **Header validation:** required columns must be present, and unknown columns are reported. **Columns the uploader may not use cause the whole file to be rejected**, before any row is processed. For example, academic columns from a campus admin.
3. **Row validation:** each row goes through the Zod row schema, then reference checks (batch, section, year map), then a uniqueness check (within the file and against the DB).
4. **Dry run:** a preview table of creates, updates (with a field diff), unchanged and rejected rows, each rejection with precise reasons (`row 14: email "x" not in an allowed domain`; `row 22: roll_no 23CS045 belongs to campus Jaipur`). Nothing is written.
5. **Confirm** (within 24 h): re-validate against the current DB state, then apply in **one transaction**. On any error, nothing is applied.
6. **Report:** a downloadable CSV of row outcomes. The `import_job` keeps it for 30 days. The import is audited (summary counts, plus a per-row audit for academic changes).

#### 14.1.2 Student import contract (IMP-01)

| Column | Required | Rules |
|---|---|---|
| `roll_no` | **Yes** | Trimmed, uppercased, pattern configurable per campus (OQ-03). Match key within the campus. **Rejected if it exists on another campus.** |
| `name` | **Yes** | 2–120 characters |
| `email` | Yes for **new** students | Must be on an allowed student domain. Unique across students. |
| `year` | Yes for **new** students | 1–6. Mapped to a batch through `batch_session_year` for the campus and the current session. A row whose `year`/`section` combination does not exist is rejected. |
| `section` | No | Must exist in the resolved batch |
| `phone` | No | E.164 or a 10-digit Indian mobile number |
| `track` | No | From the configured list |
| `github`, `linkedin`, `leetcode`, `codeforces`, `codechef`, `gfg`, `hackerrank` | No | Same normalisers as the profile (§11.2). Handle conflicts are rejected. |
| Academic columns (`tenth_pct`, `twelfth_pct`, `cgpa`, `active_backlogs`, `attendance_pct`) | No | **Super Admin only.** Ranges as in §9.8. |

Additional rules:
- The campus comes from the importer's scope (campus admin) or from a selector (HQ). There is no campus column.
- **An empty cell means no change.** Clearing a field requires the token `__CLEAR__` (documented). The preview shows it as "clear".
- Status changes (deactivation) are not done by import. They are explicit actions.
- Optionally, activation emails are sent after apply (a checkbox that is off by default).

#### 14.1.3 Academic import (Super Admin only, IMP-02)

| Variant | Columns |
|---|---|
| Summary | `roll_no, tenth_pct, twelfth_pct, cgpa, active_backlogs, attendance_pct` |
| Semester | `roll_no, semester_no, sgpa` |
| MST/UT | `roll_no, semester_no, kind (MST/UT), sequence, subject?, score, max_score, held_on` |

- The campus and batch are chosen in the UI.
- The diff preview shows old → new values for each cell.
- Every applied change produces an audit row.

#### 14.1.4 Assessment score import

`roll_no, assessment_code, assessed_on, score`. The same upsert-by-day rule applies (§11.10). It is available to HQ, and to campus admins for their own campus if OQ-21 allows.

### 14.2 Exports (EXP-01, EXP-02)

**One mechanism for every list.** Each admin and HQ list is defined once, as a `ListDefinition`:

```ts
type ListDefinition<Row> = {
  key: 'students' | 'rankings.leetcode' | 'rankings.codeforces' | 'rankings.codechef' | 'oss.leaderboard'
     | 'oss.prs' | 'verification' | 'opportunities' | 'events' | 'academics.summary' | 'academics.semester'
     | 'assessments' | 'readiness' | 'snapshot' | 'campus.comparison' | 'audit' | 'imports' | 'reports.*';
  filters: ZodSchema;                         // same schema the UI uses → URL query string
  query: (scope: Scope, f: Filters) => SQL;   // same builder the paginated UI endpoint uses
  columns: Array<{ key; header; audience: Audience; value: (row) => string | number | null }>;
  module: Module;                             // for authz
};
```

- **UI list endpoint:** `query + LIMIT/OFFSET (or keyset)`.
- **Export endpoint:** the **same `query` with no pagination**, the same `scope`, and columns filtered by the requester's audience. The **full filtered result set** is exported, not just the visible page.
- **CSV:**
  - Streamed (`csv-stringify`). UTF-8 with a BOM, so Excel reads it correctly.
  - Header row of stable `key`-based names, plus a separate human header option.
  - ISO-8601 dates in IST with an offset.
  - **Formula-injection escaping:** values beginning with `=`, `+`, `-`, `@`, tab or CR are prefixed with `'`.
  - Line breaks inside values are quoted.
  - Up to 50,000 rows synchronously.
- **PDF:**
  - Generated by the worker with @react-pdf/renderer, A4, landscape when there are more than 7 columns.
  - **Header:** report title, campus scope, applied filters (human-readable), generated-at (IST), generated-by.
  - **Footer:** page *n* of *N* and a confidentiality line ("Internal: contains student data").
  - Repeated table header on each page, readable 9–10 pt type, column selection (default: the visible columns).
  - ≤ 2,000 rows: generated on request. Larger: queued, with an in-app notification when ready. Available for 24 h at `/api/v1/exports/download/[id]` to the requester only.
- **Scope:** campus admins export only their campus's data, with campus-admin-audience columns. HQ can export one campus or all. **Students cannot export lists.** They can export only their own data.
- **Audit:** every export logs `{list_key, format, filters, row_count, columns, contains_sensitive}`. Exports with academic or contact fields require re-authentication within 15 min.

### 14.3 Audit logging (SEC-04)

**Actions that are always audited:**

| Group | Actions |
|---|---|
| Auth and access | `auth.activate`, `auth.login_failed` (aggregated), `auth.password_reset`, `auth.sessions_revoked`, `authz.denied` |
| Roles | `role.assign`, `role.revoke`, `role.title_change` |
| Campus structure | `campus.*`, `batch.*`, `section.*`, `session.*` |
| Students | `student.create`, `.update` (field diff), `.deactivate`, `.reactivate`, `.transfer` |
| Academics | `academic.*` (every field, old and new) |
| Assessments | `assessment.upsert`, `assessment.delete` |
| Verification | `work.verify`, `work.reject`, `work.correction_approved`, `pr.disqualify`, `stats.manual_verify` |
| Readiness | `scoring.config_activate`, `snapshot.create`, `snapshot.hide` |
| Settings | `settings.update` (privacy, domains, integrations) |
| Opportunities | `opportunity.create`, `.update`, `.delete`, `.publish`, `.import_approve` |
| Imports and exports | `import.apply`, `export.*` |
| Content | `content.publish` |

**Viewing:** `/hq/audit` (all) and `/admin/activity` (own campus; actor, action and entity, with before and after values for non-sensitive fields). Filters for actor, action, entity, date and campus, with export.

**Integrity:**
- Insert-only DB permissions.
- Rows are never deleted by app code.
- Retention 5 years (§10.6).
- An optional daily hash chain (each day's digest includes the previous day's) to make tampering evident (Phase 6).

---

## 15. UI/UX system, responsiveness, accessibility and reference interpretation

### 15.1 Design system

- **Brand:** an original "Campus MSOT" identity. The legacy indigo primary is kept, plus the legacy `background`, `foreground`, `card-bg`, `card-border` and `text-muted` tokens (light and dark).
- **New semantic tokens:**
  - `success`, `warning`, `danger`, `info`, each with fg, bg and border variants;
  - category tokens for readiness (Ready, Almost, Needs Work);
  - platform accents, used sparingly and always paired with a text label.
- **Typography:** a system font stack or Geist (as in legacy), with a modular scale (12/14/16/20/24/30/36). Tabular numerals in tables and scores.
- **Spacing and radius:** a 4 px base grid; radius 6/10 px; elevation via borders more than shadows (fits dark mode).
- **Components** (Radix-based, in `packages/ui`):
  - AppShell (top bar, sidebar on admin and HQ, bottom tab bar for the student portal on mobile);
  - DataTable (TanStack: server pagination, sorting, column visibility, sticky header, row actions, export button);
  - FilterBar and FilterDrawer;
  - StatTile; ScoreRing; AreaBar; StatusChip (icon plus text);
  - DataStateBadge (§12.6); EmptyState; ErrorState; PermissionDenied; Skeletons;
  - Modal, Drawer, Tabs, Toast, ConfirmDialog;
  - Form primitives with inline errors;
  - CodeEditor (CodeMirror); DiagramViewer; Countdown; Pagination.
- **Theme:** dark and light. A no-flash theme script sets the class before paint. The preference is persisted in `localStorage` and follows the system default.

### 15.2 Responsive rules (UX-01)

| Breakpoint | Layout |
|---|---|
| **390 px (minimum supported)** | Single column. The student portal uses a bottom tab bar (Overview, Programming, Open Source, Opportunities, Me). Admin and HQ use a hamburger drawer. |
| ≥ 640 px | Two-column cards; filters in a collapsible panel |
| ≥ 1024 px | Sidebar navigation; filters in a side panel; tables at full width |
| ≥ 1280 px | Content max-width 1280; dashboards in a 12-column grid |

- **Tables under 640 px** collapse into stacked cards with key fields first (rank, name, primary metric). Secondary fields go into an expandable row. Horizontal scrolling only for HQ comparison tables, with a sticky first column.
- **Filters on mobile:** a bottom-sheet drawer with an applied-filter chip row and "Clear all".
- **Mobile IDE:** the editor and output stack vertically, with a fixed run bar. The mock-test palette becomes a sheet.

### 15.3 Accessibility (target: WCAG 2.2 AA)

- Semantic HTML, landmarks and a skip link. Every form control has a visible label. Errors are linked with `aria-describedby`.
- **Keyboard:** everything is operable by keyboard. Dialogs trap and restore focus (Radix). Tables have sortable header buttons with `aria-sort`. The IDE has documented shortcuts (Run: Ctrl/⌘+Enter) and an escape from the editor's Tab capture (Esc, then Tab).
- **Status:** never shown by colour alone. Chips combine icon, text and colour, and charts have patterns or labels plus table equivalents.
- **Contrast:** checked for both themes (≥ 4.5:1 for text, ≥ 3:1 for UI elements).
- **Motion:** `prefers-reduced-motion` is respected, which also covers diagram animations.
- **Automated checks:** axe in Playwright on every page template, plus manual screen-reader passes (NVDA and VoiceOver) on key flows before launch.

### 15.4 States

Every data view specifies five states:

| State | Behaviour |
|---|---|
| **Loading** | Skeletons with the same layout |
| **Empty** | Explains why and gives the next action: "No verified projects yet: Submit your first project" |
| **Error** | A retry button plus the request ID |
| **Stale** | A DataStateBadge with the last updated time |
| **Permission denied** | Explains who can see this, with no data leaked |

### 15.5 Reference interpretation

- **InterviewBit screenshot** (owner-supplied, 2026-11-27, of `interviewbit.com/practice/`). The live site refuses automated fetches, so this is the only reference.

  **What it shows:**
  - A light, white page with a sticky header: logo; Practice (active pill), Resources ▾, Contests, Online IDE ▾, Free Mock ▾, Events, a link to their paid product, and search; Sign In and an upsell CTA on the right.
  - A main column with an `h1`, a gradient promo carousel (webinar with speaker photo, date, time, "Certificate Included", "Register Now"), **Popular Tracks** cards (Programming, Data Science, System Design, Databases, Puzzle, each with a problem count), and **Fast Track Courses** language cards (Java, JavaScript, Python, C++, C#, each with a problem count).
  - A right rail with **Your Progress** (Solved, Attempted, Accuracy ring, locked behind sign-in), **Leaderboard** (top 3 real names with scores, blurred rows, "Sign In to View Leaderboard") and **See What's New** (Week 1 and Week 2 panels).

  **What we adopt** (structure and IA patterns, which are generic and not protected): the nav order and dropdown grouping, a promo carousel, track cards with live problem counts, language cards, a right rail with progress, leaderboard and what's-new widgets, and search in the header. All of this is specified in §11.14.1.

  **Where we deliberately differ:**
  1. Progress works anonymously (CR-17).
  2. No real student names on public pages; no blurred real data (CR-17, PRIV-01).
  3. No upsell. The CTA goes to the MSOT Student Portal.
  4. "Events" shows public events only (CR-16).
  5. We add mock-test, contest and roadmap strips.

- **We will not copy** InterviewBit's logo, name, teal brand colour, gradient banner artwork, illustrations, photos, question text, problem counts or code. Visuals use the MSOT palette (§15.1) and original iconography. A design review sign-off in Phase 5a confirms the result is original.
- **Handwritten requirements diagram:** still not in the workspace (OQ-18). If it arrives, its content is reconciled with this plan under the precedence rule (§3.1).
- **Campus names and visual identity** (logo, colours) are confirmed with the owner (OQ-02b, OQ-26). The legacy indigo is the placeholder.

---

## 16. Phased implementation roadmap

Duration assumptions:
- Durations assume **2 full-stack engineers** plus part-time design and part-time content authors. They are estimates, to be re-planned at the end of Phase 0.
- Phase 5 (public practice) depends only on Phase 1 foundations. A third engineer, or a content-heavy contributor, can therefore run it **in parallel** with Phases 2–4.

```mermaid
gantt
  dateFormat  YYYY-MM-DD
  axisFormat  %b
  section Core
  P0 Discovery & spikes          :p0, 2026-12-07, 2w
  P1 Foundations                 :p1, after p0, 5w
  P2 Student intelligence        :p2, after p1, 4w
  P3 Work & readiness            :p3, after p2, 4w
  P4 Opportunities               :p4, after p3, 3w
  P6 Reports & hardening         :p6, after p4, 3w
  section Public practice (parallel track)
  P5a Content engine + in-browser IDE + mock tests :p5a, after p1, 6w
  P5b Judge0 runner + coding judge + contests      :p5b, after p5a, 4w
```

### Phase 0: Discovery and architecture (≈ 2 weeks)

| Task | Requirements |
|---|---|
| T0.1 Resolve the working-tree deletion (OQ-17); tag `legacy-v0`; create the ADR folder | — |
| T0.2 Owner workshop. Confirm OQ-01 (domains), OQ-02 (activation, campus names), OQ-03 (roster formats), OQ-04/11/12 (visibility), OQ-05 (OSS metric), OQ-21 (assessment entry). | AUTH, PRIV |
| T0.3 **GitHub spike:** GraphQL PR search for 20 real handles. Measure points and time. Confirm `merged` and owner `__typename` fields and the advanced-search syntax. Prototype the OAuth no-scope flow. | OSS-04 |
| T0.4 **Codeforces spike:** batch `user.info`, `user.status` pagination, limiter, Cloudflare behaviour | CP-03 |
| T0.5 **LeetCode and CodeChef policy:** legal/ToS review. Email CodeChef for API access. Decide OQ-06. | CP-02, CP-04 |
| T0.6 **Opportunity sources:** get an Adzuna key; verify India support and quotas; verify the Greenhouse and Lever endpoints; ask Devfolio and Unstop about partner feeds | OPP-06 |
| T0.7 **Runner spike:** Pyodide and JS worker prototype; Judge0 1.13.x on a throwaway VM with networking disabled; run the abuse test set | IP-06 |
| T0.8 Hosting and region decision (OQ-15); email provider (OQ-22); domain DNS (SPF, DKIM, DMARC) | REL-01 |
| T0.9 Design: wireframes for the student dashboard, leaderboard, profile modal, admin queue, HQ overview and practice landing. The practice landing follows §11.14.1 and the InterviewBit screenshot interpretation in §15.5. The handwritten diagram is still pending (OQ-18). | UX-01 |

**Deliverables:** updated `plan.md`, ADRs (stack, DB, auth, runner, integrations), spike reports, wireframes.

**Exit criteria:**
- Blocking questions are answered or have explicit interim defaults.
- The spikes prove the GitHub and Codeforces budgets.
- The runner approach is agreed.

### Phase 1: Foundations (≈ 5 weeks)

| Task | Requirements |
|---|---|
| T1.1 pnpm monorepo scaffold (`apps/web`, `apps/worker`, `packages/{db,core,integrations,ui,config}`); lint, typecheck and test in CI; Docker Compose (Postgres, Mailpit) | REL-01 |
| T1.2 Drizzle schema v1: tenancy, identity, roles, students, enrolment, profiles, external accounts, settings, audit, import jobs. Migrations and seeds (`seed:dev`, `seed:prod-bootstrap`). | DATA |
| T1.3 Better Auth integration: sessions, cookies, rate limits, TOTP for Super Admin, password reset, session list and revocation | AUTH-04, AUTH-05 |
| T1.4 Roster activation flow (§6.2) and staff invite flow; `bootstrap:super-admin` CLI | AUTH-01–03, AUTH-06 |
| T1.5 **Authz core:** Viewer, `can`, `scopeFor`, branded Scope, field registry, projectors, `action()` wrapper, audit helper; the **authorization matrix test harness** | SEC-01, PRIV-02/03 |
| T1.6 `proxy.ts` (redirects, headers, request ID); CSP; noindex and robots rules | PRIV-01, SEC-03 |
| T1.7 HQ: campus, session, batch, section, year-map management | HQ-02 |
| T1.8 HQ: admin assignment and revocation with constraints | HQ-03 |
| T1.9 Campus admin: student list, add, edit, deactivate; student CSV import (dry run, confirm, report) | CA-02, IMP-01 |
| T1.10 Student onboarding gate and Edit Profile (links, normalisers, sharing opt-ins); GitHub OAuth ownership | PROF-01–05 |
| T1.11 Export framework (`ListDefinition`, CSV streaming), first applied to the student list; PDF pipeline skeleton in the worker | EXP-01 (partial) |
| T1.12 Worker scaffold with pg-boss; job dashboard skeleton `/hq/jobs` | REL-01 |
| T1.13 Staging deployment, backups configured, Sentry, uptime checks | REL-01 |

**Deliverables:** a deployable staging app where HQ can configure campuses and admins, campus admins can import and manage students, and students can activate and complete their profiles.

**Exit criteria:**
- The authorization matrix test passes for every Phase 1 action, including cross-campus tampering.
- A non-Mirai email cannot activate.
- A Mirai-domain email with no roster record cannot activate.
- The import dry run writes nothing.
- Practice routes remain public (placeholder page).

### Phase 2: Student intelligence (≈ 4 weeks)

| Task | Requirements |
|---|---|
| T2.1 Integration framework: adapter interface, HTTP client with limiter, `platform_sync_state`, scheduling, canaries, data states | INT-01 |
| T2.2 GitHub adapter: PR sync, OSS policy v1, PR classification, contributions; `oss_metrics_current` | OSS-01–06 |
| T2.3 Codeforces adapter (batch info, rating, status) | CP-03 |
| T2.4 LeetCode, CodeChef and GFG manual-stat flows and the verification queue item type; automated adapters only if OQ-06 allows | CP-02, CP-04, CP-08 |
| T2.5 Programming leaderboards (3 tabs, cohort, campus and all scopes, filters, pinned own row, exports) | CP-01, CP-05–07 |
| T2.6 Open Source Tracker: summary, leaderboard with metric selector, PR detail page, admin disqualification | OSS-01–03 |
| T2.7 Directory and profile modal/page with field projections; resume opt-in | PROF-06, PRIV-02 |
| T2.8 `coding_metrics_history` weekly capture | RPT-01 |

**Exit criteria:**
- Real GitHub and Codeforces data on staging for test handles.
- Stale and failed states render correctly, and no false zeros appear.
- Students see their cohort only.
- Anonymous users get a 401 or redirect on every member route and API.

### Phase 3: Work and readiness (≈ 4 weeks)

| Task | Requirements |
|---|---|
| T3.1 Work-item schema and forms (projects, achievements, certificates, hackathons, OSS evidence and programmes); state machine; correction flow | WORK-01–04 |
| T3.2 Verification queue with review controls, impact preview, notifications | CA-03 |
| T3.3 Academic grid and import (HQ), audit, enforcement tests | ACAD-01–02 |
| T3.4 Assessment types, entry grid and import (upsert by day) | RDY-02 |
| T3.5 **Scoring engine** (pure) and golden tests; config schema; recompute jobs; ranks | RDY-01, RDY-03, RDY-04 |
| T3.6 Readiness config UI (versioning, validation, preview, activation) | RDY-01 |
| T3.7 Student dashboard (overview, breakdown, top-3 next steps, work summary, coverage) | RDY-05, DASH-01 |
| T3.8 Campus admin overview and follow-up list; HQ overview v1 | CA-01, HQ-01 |
| T3.9 Quarterly snapshots (create, browse, compare, student deltas) | RDY-06 |

**Exit criteria:**
- The golden tests pass, including the worked example in §13.3.
- Pending items do not affect scores.
- A campus admin gets 403 on every academic mutation.
- A weights total other than 100 cannot be saved.
- A snapshot is immutable and records its config version.

### Phase 4: Opportunities (≈ 3 weeks)

| Task | Requirements |
|---|---|
| T4.1 Opportunity schema, targeting, admin CRUD (campus and HQ), validation | OPP-02, OPP-05 |
| T4.2 Student portal: tabs, cards, filters, search, bookmarks, "matches my profile" (roster-only fields) | OPP-01, OPP-03, OPP-04 |
| T4.3 Lifecycle job (closing soon, closed, auto-archive) | OPP-06 |
| T4.4 Source adapters (Adzuna; curated Greenhouse/Lever boards; RSS); candidate review queue; deduplication | OPP-06 |
| T4.5 Events and clubs (campus scoped), migrated from the legacy concepts | CA-04 |

**Exit criteria:**
- A campus admin can manage only their own campus's listings.
- HQ can multi-target.
- Imported items carry attribution and deduplicate correctly.
- Anonymous users cannot list opportunities.

### Phase 5a: Public practice, content engine and in-browser IDE (≈ 6 weeks, parallel)

| Task | Requirements |
|---|---|
| T5a.1 Content schema (categories, topics, questions, MCQ and short answers, test papers, diagrams, roadmaps, versions); CMS screens; YAML import; `content/` seed | IP-03, IP-10 |
| T5a.2 Public catalogue, topic pages, question bank with filters, MCQ and short-answer grading on the server | IP-01–03 |
| T5a.3 Diagram system: Mermaid, sanitised SVG, the first 8 interactive DSA components; accessibility | IP-08 |
| T5a.4 Mock-test engine (practice and timed, autosave, results analysis, anonymous token, history for students) | IP-07 |
| T5a.5 In-browser IDE (CodeMirror; JS/TS worker; Pyodide); sample-test run | IP-05 |
| T5a.6 Quiz-style contests (MCQ) as an interim | IP-09 (partial) |
| T5a.7 Public header (dropdowns, search palette, Student Sign In plus Portal CTA) and the practice landing per §11.14.1: accessible promo carousel (`promo_banner` CMS), track and language cards with cached problem counts, right-rail widgets (anonymous progress from `localStorage`; client-island practice summary; privacy-safe leaderboard; what's-new feed); public `/events` page; SEO (sitemap for public pages only, metadata, caching and revalidation) | PUB-01–02, IP-10, IP-11, CR-16, CR-17 |
| T5a.8 Launch content authored and reviewed (OQ-09 targets) | IP-01 |

**Exit criteria:**
- An anonymous visitor can use topics, the question bank, diagrams, mock tests and the IDE with no login prompt.
- Answer keys and hidden data never appear in payloads (automated check).
- The axe check passes.

### Phase 5b: Server judge and contests (≈ 4 weeks)

| Task | Requirements |
|---|---|
| T5b.1 Provision the runner VM (IaC); Judge0 ≥ 1.13.1; firewall with no egress; auth token; monitoring | IP-06 |
| T5b.2 Runner gateway (limits, rate limits, Turnstile, option stripping, hidden-test batch, verdict aggregation) | IP-05, IP-06 |
| T5b.3 Coding questions with hidden tests; Submit; signed-in progress | IP-04 |
| T5b.4 Programming contests (ICPC and points scoring, tie-breaks, abuse limits, leaderboard, moderation) | IP-09 |
| T5b.5 Runner abuse test suite in staging; incident runbook | IP-06 |

**Exit criteria:**
- The abuse suite is contained: no network, no host access, limits enforced.
- Contests run end to end anonymously.

### Phase 6: Reports, exports and hardening (≈ 3 weeks)

| Task | Requirements |
|---|---|
| T6.1 Every remaining `ListDefinition` export (CSV and PDF) across admin and HQ lists; PDF layout polish | EXP-01–02 |
| T6.2 Reports (§11.13) and HQ comparisons; snapshot comparison exports | RPT-01, HQ-01 |
| T6.3 Audit viewer, the optional hash chain, retention and purge jobs | SEC-04, PRIV-07 |
| T6.4 Security review: authz matrix coverage at 100%, dependency audit, CSP review, external pen-test of IDOR and tenancy (recommended), optional RLS evaluation | SEC-* |
| T6.5 Performance tests (k6) on leaderboards, directory, exports and the practice landing page; indexes tuned | REL-01 |
| T6.6 Backup and restore drill; runbooks (incidents, platform API breakage, runner compromise) | REL-01 |
| T6.7 Accessibility audit (automated and manual); responsive QA at 390, 768, 1024 and 1440 px | UX-01 |
| T6.8 Production cut-over: domains, OAuth apps, secrets, seed bootstrap, roster import, Super Admin bootstrap, smoke tests | — |

**Exit criteria:** the launch checklist (§21) is fully green.

### MVP versus later

| | Scope |
|---|---|
| **MVP (launch)** | Phases 0–4 and 6, plus Phase 5a |
| **Fast follow** | Phase 5b (server judge and programming contests), automated LeetCode and CodeChef (if approved), RLS defence in depth, blogs (if OQ-19 says yes), snippet sharing, alumni access |

No requirement is dropped. Everything in the master prompt maps to a phase above.

---

## 17. Testing strategy and acceptance checklist

### 17.1 Test layers

| Layer | Tooling | What it covers |
|---|---|---|
| Unit | Vitest | Scoring engine (golden and property tests), URL and handle normalisers, Zod schemas, CSV parsing and escaping, OSS policy classifier, dedupe key, data-state mapping, ranking ties |
| Integration (DB) | Vitest + Postgres in Docker; transactional fixtures | DAL scoping, constraints (one active enrolment, unique handles, PR dedup, upsert-by-day), import apply and rollback, snapshot freeze, audit writes |
| Authorization matrix | Generated from `authz.matrix.ts` | Every action and route × fixture role → allow or deny; **payload key allowlists**; ID tampering in path, query and body (§10.3) |
| Adapter contract | Recorded fixtures + nightly canary | GitHub, Codeforces, (LeetCode, CodeChef), Adzuna normalisation and error mapping |
| API | Supertest-style requests against route handlers | Exports (full set, scope, columns), runner gateway (limits, option stripping), test attempts, contests |
| E2E | Playwright (desktop + 390 px mobile) | Key flows (§6), including anonymous practice and admin queues |
| Accessibility | @axe-core/playwright + manual screen-reader passes | All page templates; modals; tables; IDE; mock-test runner |
| Security | Automated and manual | CSRF, XSS payloads in markdown and profile fields, CSV injection, open-redirect checks on `next=`, rate limits, session revocation, runner abuse suite |
| Performance | k6 | Leaderboard p95 < 300 ms server time at 50 rps; directory search; 10k-row CSV export < 10 s |
| Responsive | Playwright screenshots at 390, 768, 1024 and 1440 px | Visual regressions on key screens |

### 17.2 Acceptance checklist (traceable)

Each item below is an automated test unless it is marked (M) for manual or (M+A) for manual plus automated.

**Public Interview Practice**

| AC | Criterion | Requirements |
|---|---|---|
| AC-PUB-01 | An anonymous visitor opens `/practice`, a topic, `/learn/diagrams/*`, `/ide`, `/ide/[language]`, `/mock-tests`, `/contests` and `/events` with **no** redirect to login | PUB-01 |
| AC-PUB-02 | An anonymous visitor starts **and completes** a timed mock test and sees the analysis. No login prompt appears at any step. | IP-07 |
| AC-PUB-03 | An anonymous visitor runs code in the IDE (5a in-browser; 5b via the runner) | IP-05 |
| AC-PUB-04 | Runner isolation: fork bomb, infinite loop, 1 GB allocation, `connect()` to the internet, file writes outside the sandbox and 10 MB of output are all contained; the time and memory limits are reported | IP-06 |
| AC-PUB-05 | Practice page payloads contain no MCQ correctness flags, hidden test cases or reference solutions | IP-03, IP-04 |
| AC-PUB-06 | Every `/app/*`, `/admin/*` and `/hq/*` route and member API called anonymously returns a redirect or 401 with **no data**, and has the noindex header | PRIV-01 |
| AC-PUB-07 | The public contest leaderboard shows display names only, unless a verified student has opted in | IP-09 |
| AC-PUB-08 | Three checks on the practice landing page. (1) The cached HTML for `/practice` and topic pages contains no user or student data; the test signs in, fetches the page, and diffs it against the anonymous response. (2) The "Your progress" widget works anonymously from `localStorage`. (3) The anonymous leaderboard widget contains no real student names, and locked states contain no real data. | CR-17, PRIV-01, PRIV-03 |
| AC-PUB-09 | The promo carousel can be paused, is keyboard-operable, and does not auto-advance under `prefers-reduced-motion`. `/events` lists only events with `visibility = public`. | UX-01, CR-16 |

**Authentication and profile completion**

| AC | Criterion | Requirements |
|---|---|---|
| AC-AUTH-01 | Activation with a non-allowed domain sends no email, creates no account and shows the generic message | AUTH-01 |
| AC-AUTH-02 | An allowed-domain email **without** a roster record cannot activate | AUTH-02 |
| AC-AUTH-03 | A roster student activates (correct roll number), is redirected to onboarding and completes GitHub, LinkedIn, Resume and LeetCode | AUTH-03, PROF-01 |
| AC-AUTH-04 | Codeforces, CodeChef, GFG and HackerRank can be added later from Edit Profile | PROF-02 |
| AC-AUTH-05 | A student with an incomplete profile gets `PROFILE_INCOMPLETE` from member APIs and is redirected from member pages, **but** can use all of Practice | PROF-04 |
| AC-AUTH-06 | The 6th wrong roll number burns the token; login rate limits trigger; a password reset revokes all sessions | AUTH-04 |
| AC-AUTH-07 | "Sign out everywhere" invalidates other sessions immediately | AUTH-05 |
| AC-AUTH-08 | There is no public route that creates staff or admin accounts; staff invites require Super Admin | AUTH-06 |

**Roles and campus isolation**

| AC | Criterion | Requirements |
|---|---|---|
| AC-ROLE-01 | A Ghaziabad campus admin cannot read or mutate Jaipur or Bangalore students, opportunities, events, work items, rankings or exports by **URL ID, request body, query string or direct API call** (404 or 403, audited `authz.denied`) | DS-1, SEC-01 |
| AC-ROLE-02 | The President has the same operational campus-admin permissions as other titles **and** keeps their student dashboard and profile | CR-09 |
| AC-ROLE-03 | Super Admin adds a new campus, batch and section and assigns a campus admin **without a deployment**; the new admin's scope works immediately | HQ-02, HQ-03 |
| AC-ROLE-04 | Revoking the President role keeps the student account, profile, work and scores | HQ-03 |
| AC-ROLE-05 | A campus admin gets 403 on academic mutations, scoring configuration, role management, campus CRUD and global settings (UI hidden, API rejected) | ACAD-02 |
| AC-ROLE-06 | Super Admin edits academic marks and sees cross-campus comparisons | ACAD-01, HQ-01 |
| AC-ROLE-07 | A campus admin who is also a student cannot verify their own work item | §4.4 |
| AC-ROLE-08 | Assigning a second active campus-admin grant to the same user is rejected | HQ-03 |

**Profiles and links**

| AC | Criterion | Requirements |
|---|---|---|
| AC-PROF-01 | A student can edit bio, links and skills but **cannot** change roll number, campus, batch, section or academic fields (attempts are ignored or rejected) | PROF-05 |
| AC-PROF-02 | A project without a live URL fails validation; a project without a repo URL saves | WORK-01 |
| AC-PROF-03 | Achievements and certificates are saved as links. No upload control exists anywhere, and the upload endpoint does not exist. | WORK-02, PRIV-06 |
| AC-PROF-04 | A verified student opens another student's profile (modal and direct URL) and the external profile buttons; the email, phone, roll number, academic data, readiness and private notes keys are **absent** from the payload | PROF-06, PRIV-03, PRIV-05 |
| AC-PROF-05 | An anonymous visitor requesting the same profile URL or data gets a redirect or 401 | PRIV-01 |
| AC-PROF-06 | URL normalisers accept the valid variants listed in §11.2 and reject wrong-platform URLs | PROF-03 |

**Platform stats and Open Source Tracker**

| AC | Criterion | Requirements |
|---|---|---|
| AC-CP-01 | `/app/programming` opens on LeetCode; the Codeforces and CodeChef tabs load independently | CP-01 |
| AC-CP-02 | Not linked, failed, stale, not available and manual-pending states each render their own label. **A NULL metric is never rendered as 0.** | CP-08, OSS-06 |
| AC-CP-03 | A student's leaderboard contains only their campus and batch cohort, with the scope badge shown; campus and all scopes need admin or HQ | CP-07 |
| AC-OSS-01 | The tracker shows open, merged and closed-unmerged counts separately, with repositories and organisations where available | OSS-01, OSS-02 |
| AC-OSS-02 | The OSS leaderboard defaults to the documented metric (merged qualifying) and the correct scope | OSS-03 |
| AC-OSS-03 | The same PR seen in two syncs is stored once; a self-owned repository's PR is not qualifying; a bot PR is excluded | OSS-05 |
| AC-OSS-04 | Only merged, external, verified-account, non-disqualified PRs feed the Open Source readiness area | RDY-03 |

**Opportunities**

| AC | Criterion | Requirements |
|---|---|---|
| AC-OPP-01 | A student filters by category, year, eligibility, age, deadline, paid status and stipend, location and skills, and the results match | OPP-03 |
| AC-OPP-02 | A campus admin can create, edit and delete only their campus's listings; attempts on others get 404 or 403 | OPP-05 |
| AC-OPP-03 | HQ publishes one listing to two campuses and to all campuses; visibility is correct for each campus | OPP-05 |
| AC-OPP-04 | An imported item keeps source attribution and `last_checked_at`; a duplicate import updates the existing item and does not create a new one; an expired item auto-archives | OPP-06 |
| AC-OPP-05 | An anonymous visitor cannot list or read opportunities | PRIV-01 |
| AC-OPP-06 | "Matches my profile" never uses gender or age | OPP-04 |

**Readiness and academic data**

| AC | Criterion | Requirements |
|---|---|---|
| AC-RDY-01 | Each of the seven areas matches the formula in §13.3 (golden tests, including the worked example totalling 61.3) | RDY-01 |
| AC-RDY-02 | A pending or rejected work item leaves the score unchanged; verifying it changes the score by the previewed amount | RDY-03 |
| AC-RDY-03 | Missing tests or handles show missing-state text and score 0 in that component | RDY-03 |
| AC-RDY-04 | A weights total other than 100 cannot be saved, and the UI shows the running total | RDY-01 |
| AC-RDY-05 | Category boundaries: 49.9 is Needs Work, 50.0 is Almost, 69.9 is Almost, 70.0 is Ready; changed thresholds apply after activation | RDY-04 |
| AC-RDY-06 | A snapshot `2026-Q4` freezes scores, ranks and config version; it is immutable; students see their change | RDY-06 |
| AC-RDY-07 | Saving the same student, test and date twice updates one row; a different date creates history; the latest date is used | RDY-02 |
| AC-RDY-08 | A campus admin cannot edit academic marks through the UI (no controls) **or** the API (403) | ACAD-02 |

**CSV, PDF and operations**

| AC | Criterion | Requirements |
|---|---|---|
| AC-EXP-01 | With filters that match 237 rows and 25 per page, the CSV and PDF exports contain **237** rows | EXP-01 |
| AC-EXP-02 | A campus admin's export contains only their campus and permitted columns; HQ can export across campuses | EXP-02 |
| AC-EXP-03 | A value `=HYPERLINK(...)` is exported as `'=HYPERLINK(...)` | EXP-01 |
| AC-EXP-04 | The PDF shows title, scope, filters, generated-at and page numbers | EXP-01 |
| AC-IMP-01 | A dry run shows row-level create, update and reject results with reasons and writes **nothing**; confirm applies everything or nothing | IMP-01 |
| AC-IMP-02 | A roll number that belongs to another campus is rejected; an empty cell does not overwrite; `__CLEAR__` clears | IMP-01 |
| AC-IMP-03 | A campus admin uploading academic columns has the file rejected at header validation | IMP-02 |
| AC-OPS-01 (M+A) | A backup restore into a fresh instance succeeds; the restore procedure is documented and timed | REL-01 |
| AC-OPS-02 | Every audited action listed in §14.3 writes an audit row with before and after values | SEC-04 |
| AC-UX-01 (M+A) | Key screens pass axe and are usable at 390 px; status chips carry text and icons | UX-01 |

---

## 18. Performance, reliability, backups, observability and operations

### 18.1 Performance

- **Public practice:**
  - Pages are statically generated or cached with Next 16 Cache Components (`use cache` plus `cacheTag`), and revalidated on publish.
  - Static assets come from a CDN.
  - Pyodide loads lazily, only on IDE pages.
  - Target: LCP < 2.5 s on 4G mid-range mobile.
- **Member and admin pages:**
  - Dynamic and private, rendered on the server with streaming.
  - Leaderboards read precomputed `*_metrics_current` tables with indexed sorts.
  - Keyset pagination for large lists (audit, PRs).
  - Page sizes are capped (≤ 100).
- **Search:** `pg_trgm` and `tsvector`. No external search engine is needed at this scale.
- **Background work:** every sync, recompute, import apply, PDF export and snapshot runs in the worker. Web requests never call third-party platforms synchronously, except to validate a handle at link time (Codeforces `user.info`, with a 3 s timeout and a soft failure).
- **DB:** connection pooling (pgBouncer or the provider's pooler); slow-query logging at 200 ms; `EXPLAIN` review for list queries in pull requests.

### 18.2 Reliability

- **Idempotent jobs:** singleton keys and state machines (import, export, snapshot).
- **Retries:** jobs retry with exponential backoff and alert after the final failure. Adapters degrade to the last good data.
- **Health checks:** `/api/health` (liveness), `/api/ready` (DB connection), and the worker heartbeat in `/hq/jobs`.
- **Zero-downtime deploys:** expand/contract migrations, rolling container updates, migrations as a separate pre-deploy step.
- **Duplicate prevention:** DB unique constraints back up every "no duplicate" rule (PRs, opportunities, assessment-day entries, snapshot labels, admin grants).

### 18.3 Backups and restore

| Item | Policy |
|---|---|
| Managed PITR | ≥ 7 days (prefer 30) |
| Logical backup | Nightly `pg_dump` to separate, encrypted storage in another account or region. Retention: 30 daily, 12 monthly. |
| Restore procedure (documented runbook) | Provision a new instance → restore PITR to a timestamp, or load the dump → run migrations to the current version → point staging at it → verify row counts and a sample → promote or swap the connection string. **RTO 4 h, RPO 15 min** (targets for the owner to confirm). |
| Drills | Quarterly restore into staging, timed and recorded (AC-OPS-01) |
| Ownership | Named production owner for backups and on-call (OQ-14) |

### 18.4 Observability

- **Logs:** pino JSON logs with a request ID, user ID hash, route, latency and outcome. Personal data and secrets are scrubbed.
- **Errors and traces:** Sentry for web and worker, with source maps, a release tag and alert rules (new issue, error spike).
- **Metrics dashboard** (Sentry or the host's metrics):

  | Area | Metrics |
  |---|---|
  | Web | Request rate, p95 latency, 5xx rate |
  | Jobs | Queue depth, job failures by type |
  | Adapters | Success rate per platform; canary status |
  | Runner | Queue length, latency, rejections |
  | Auth | Activation funnel, login failures |

- **`/hq/jobs`:** a dashboard of per-adapter health, last runs, failures with reasons, and a manual re-run.
- **Uptime:** an external monitor on `/` and `/api/ready` every minute.

### 18.5 Operations

- **Environments:** `local`, `staging` and `production`. Staging uses synthetic data and never holds production student data.
- **Runbooks:**
  - incident response;
  - platform API breakage (switch to manual mode);
  - runner compromise (destroy and rebuild the VM, rotate the token);
  - credential rotation;
  - restore;
  - bulk-import mistakes (restore from the audit log or PITR);
  - start-of-term tasks (new session, year map, new batch import).
- **Routine:**
  - monthly dependency updates and runner patching;
  - quarterly restore drill and access review (who holds admin grants);
  - per-term roster import and session rollover.

---

## 19. Risks, mitigations and edge cases

### 19.1 Risk register

| # | Risk | Likelihood / impact | Mitigation |
|---|---|---|---|
| R1 | LeetCode or CodeChef data cannot be collected automatically within the platforms' terms | High / High | Manual, admin-verified mode is the default. Ask for permission (CodeChef API access). Feature-flagged adapter. Clear "Self-reported" labelling. Monthly reminders. |
| R2 | Undocumented endpoints change, if they are ever enabled | High / Medium | Contract tests, a daily canary, automatic fallback to manual, no hard dependency |
| R3 | A sandbox escape in the code runner | Low–Medium / Critical | Phase 5a in-browser first. Judge0 ≥ 1.13.1 on a dedicated VM with no secrets and no egress. Option stripping. Patching. Abuse suite. Rebuildable infrastructure. |
| R4 | Cross-campus data leak through a DAL bug | Medium / High | Branded Scope, an authz matrix test that covers every action, payload allowlists, an external pen-test, optional RLS |
| R5 | A student officer (President or VP) sees classmates' sensitive data | Medium / High | Field visibility tiered by title (§4.5), audit of drill-downs, HQ configuration |
| R6 | Handle impersonation (claiming someone else's profile) | Medium / Medium | GitHub OAuth ownership. Unique handles. Admin verification of manual stats. Conflict flags. Optional bio-token check for Codeforces and LeetCode (later). |
| R7 | Gaming open-source metrics with trivial PRs or friends' repositories | Medium / Medium | Merged-only for readiness. Self-owned and denylist exclusions. Optional exclusion of other students' repositories. Admin disqualification with reason. |
| R8 | Roster data quality (bad emails, roll formats) blocks activation | High / Medium | Dry-run import with precise errors. Per-campus roll patterns. Resend activation. Admin tools to fix records. |
| R9 | Interview Practice content volume is the long pole | High / Medium | Separate parallel track. Content targets agreed (OQ-09). YAML bulk import. Content ownership assigned. Engine can ship before full content. |
| R10 | Email deliverability into institutional inboxes | Medium / High | SPF, DKIM and DMARC. A reputable provider. Plain-text alternative. Admin "resend" and a status check. |
| R11 | GitHub search limits at larger scale | Low / Medium | Incremental syncs, a token bucket, date-window splitting, a GitHub App for higher limits, staggered schedules |
| R12 | Opportunity scraping temptation or terms violations | Medium / Medium | Only official APIs, RSS and public boards. Attribution. Review queue. Manual entry. |
| R13 | Legal and compliance (India's DPDP Act, consent, retention) | Medium / High | Retention policy (§10.6), data export, minimal personal data, legal review before launch (OQ-24) |
| R14 | Scope creep and timeline overrun | High / Medium | Phase gates and exit criteria. MVP defined. Parallel practice track. Re-plan after Phase 0. |
| R15 | Small team and bus factor | Medium / Medium | ADRs, runbooks, conventional stack, CI tests as documentation, this plan |

### 19.2 Edge cases (behaviour defined)

| Case | Behaviour |
|---|---|
| A student transfers campus | HQ only. The current enrolment ends and a new one starts in the target campus and batch. Snapshots keep the old campus. Admin grants at the old campus are revoked automatically, with a prompt. Platform data carries over. |
| A student repeats a year | A new enrolment row (`reason=repeat`) in another batch. The student is ranked in the new cohort. |
| Graduation | Status `graduated`. Excluded from active rankings and directories. Read-only alumni access is still to be decided. |
| Deactivated while holding an admin grant | Deactivation prompts HQ to revoke the grant. Admin access is suspended immediately. |
| A President is also a reviewer | Cannot review their own items. Their own items go to the other admins or HQ. |
| Duplicate emails in the roster across campuses | Rejected at import (unique `official_email`) |
| A staff member who is also a former student | One user can have a student record (inactive) and a staff grant. The UI shows the role switcher clearly. |
| Two students claim the same handle | The second claim is blocked with "This handle is already linked. Contact your campus admin." The admin resolves it. |
| A platform handle is renamed (GitHub) | Matched by GitHub user ID. The login updates automatically. |
| A deadline without a time zone (imported) | Defaults to the source's time zone if known, otherwise IST, and is flagged in review |
| A contest straddles daylight-saving changes for foreign viewers | Times are stored in UTC and shown in IST and the local time zone |
| A campus is archived | Read-only for HQ. Hidden from public pages and selectors. The archive is blocked while active students remain. |
| Readiness config changes mid-quarter | Scores are recomputed. The previous snapshot keeps its old version. Deltas are labelled when versions differ ("scoring rules changed"). |
| A student unlinks GitHub | PRs are kept but marked from an unlinked account. They stop counting until the account is re-linked. |
| An anonymous visitor loses the attempt cookie | The result can no longer be retrieved (documented). Signed-in students have a persistent history. |
| CSV with mixed line endings or a BOM | The parser normalises both. Non-UTF-8 files are rejected with guidance. |
| A very large export | Asynchronous PDF; streamed CSV; row caps with a clear message |

---

## 20. Open questions and configuration values

| ID | Question | Impact | Recommended default | Owner | Blocks |
|---|---|---|---|---|---|
| **OQ-01** | The exact Mirai student email domain(s) for **every** campus, and the staff domain(s)? (`msot-hiet.org` is in use by at least one student; are there per-campus domains?) | Activation (AUTH-01) | Configurable allowlist; seed `msot-hiet.org` in staging only after confirmation | Mirai HQ IT | **Yes: production activation** |
| **OQ-02** | Activation policy: is roster match + roll number + email verification required? (a) Can a domain email alone suffice? (b) Official campus names (is "Rathinam · Bangalore" correct, and confirm the Ghaziabad and Jaipur names)? (c) Does Mirai use Google Workspace or Microsoft 365 for these domains, which would allow SSO? | Auth design, seed data | Roster + roll number + email link; SSO as an add-on if available | Mirai HQ | **Yes: production launch** (dev proceeds with defaults) |
| **OQ-03** | Actual student counts, roll-number formats, batch and session labels, and sections per campus? Is a roll number globally unique? | Import validation, constraints | Unique per campus + cross-campus rejection at import | Campus offices | **Yes: production roster import** |
| OQ-04 | Can ordinary students see profiles from all Mirai campuses? | Directory scope | Yes, permitted fields only; rankings stay cohort-only | HQ | No |
| OQ-05 | Default Open Source leaderboard metric? | OSS UI | **Merged qualifying PRs**; selector for total, open and closed | HQ | No |
| **OQ-06** | Data policy for LeetCode (ToS prohibits scraping) and CodeChef (no public API): manual only, seek permission, or accept the risk of the unofficial endpoint? | CP data quality | **Manual + admin-verified**; request CodeChef API access; adapter flag off | HQ + legal | **Yes: for automated adapters only** |
| OQ-07 | Which opportunity sources may be integrated (Adzuna, specific company boards, partner feeds from Devfolio, Unstop or others)? | OPP imports | Adzuna + curated ATS boards + manual | HQ placements team | No |
| **OQ-08** | IDE languages at launch, and the infrastructure and budget for secure server execution? | Phase 5b | C, C++, Java, Python, JS; one dedicated VM | HQ + tech lead | **Yes: Phase 5b only** |
| **OQ-09** | Who owns Interview Practice content, which licensed or original question banks may be used, and what are the launch content targets? | Phase 5a launch | Original content authored by an MSOT team; targets in §11.14.2 | HQ academics | **Yes: public content launch** |
| OQ-10 | Anonymous mock-test results: session only, or also downloadable? | Practice UX | Session/token for 7 days + browser print-to-PDF; purge after 30 days | HQ | No |
| OQ-11 | Can campus admins manage clubs and events? Should any title get narrower permissions? Can students see their own academic records? | Permissions | Clubs and events yes; same operational permissions for every title; sensitive fields tiered by title (§4.5); students see their own academics | HQ | No |
| OQ-12 | Is cross-campus student profile viewing allowed? (Same as OQ-04, for HQ sign-off) | Privacy | Allowed for permitted fields | HQ | No |
| OQ-13 | Final readiness weights and thresholds, Year 1 exceptions, and the mentor rating rubric (what earns 1–5)? | Scoring | Defaults in §13.2; a rubric is drafted by HQ | HQ academics | No (defaults are configurable) |
| OQ-14 | Snapshot schedule, and who owns backups and production operations? | Ops | Manual snapshots at quarter end with reminders; a named ops owner | HQ | No (needed before launch) |
| **OQ-15** | Hosting target, region and budget? Separate runner service? | Deployment | Containers + managed Postgres in an India region; separate runner VM | HQ + tech lead | **Yes: for production setup** |
| OQ-16 | Is the legacy MongoDB deployed with real data that must be migrated? | Migration | Assume seed-only; a migration script if not | Repo owner | No |
| OQ-17 | Was the uncommitted deletion of all files in the working tree intentional? | Repo hygiene | Tag `legacy-v0`, start the new monorepo here | Repo owner | No |
| OQ-18 | The InterviewBit `/practice` screenshot was **received** on 2026-11-27 and is interpreted in §15.5. Please add the **handwritten requirements diagram** (and optionally the screenshot) to the repo, e.g. `docs/references/` | UI fidelity, possible missed requirements | Text plus screenshot interpretation (§15.5) | Owner | No (needed before Phase 5a design sign-off) |
| OQ-19 | Keep blogs and newsletters (legacy modules)? | Scope | Park until after launch; member-only if kept | HQ | No |
| OQ-20 | Can online mock tests ever feed readiness (proctored or scheduled windows)? | Scoring integrity | No by default; per-paper flag for HQ | HQ | No |
| OQ-21 | Can campus admins enter non-academic readiness assessment scores (aptitude, mock interview, GD, DSA, OS, DBMS, CN, OOP, SD)? | Permissions | Yes, for their own campus; HQ can switch it off | HQ | No |
| OQ-22 | Email provider and sending domain? | Activation | A transactional provider with SPF, DKIM and DMARC on a Mirai subdomain | HQ IT | Yes: production activation |
| OQ-23 | Breached-password check (k-anonymity API) acceptable? | Auth | Optional; on if approved | HQ IT | No |
| OQ-24 | Legal review: DPDP Act obligations, consent text, retention periods, alumni data | Compliance | Defaults in §10.6 pending review | HQ legal | Yes: production launch |
| OQ-25 | Must GitHub ownership be verified (OAuth) for PRs to count toward readiness? | Integrity | Yes | HQ | No |
| OQ-26 | Brand assets (logo, colours, typeface) for the "Campus MSOT" identity | UI | Legacy indigo placeholder | HQ | No |
| OQ-27 | Should the public practice page show **any** leaderboard? Options: (a) none; (b) opt-in contest display names only; (c) real names of opted-in verified students. The reference shows real names publicly, which conflicts with PRIV-01 unless consent is explicit. | Privacy, engagement | **(b)** for anonymous visitors; a cohort practice leaderboard for signed-in verified students only | HQ | No |
| OQ-28 | Who manages the practice promo carousel and public events, and do webinar speakers consent to their name and photo appearing? | Content operations | HQ (or the content editor role); a speaker-consent checkbox on `promo_banner` and public events | HQ | No |

**Configuration values with defaults** (all editable in `/hq/settings`, and audited):

| Setting | Default |
|---|---|
| Allowed student and staff domains | To be confirmed by OQ-01 |
| Leaderboard student scope | `cohort` |
| Cross-campus directory | `true` |
| Staleness thresholds | API 72 h; manual 45 days |
| Sync cadence | GitHub 24 h; Codeforces 12 h; opportunity sources 6–24 h |
| Closing-soon window | 7 days |
| Auto-archive after deadline | 14 days |
| Runner limits | §11.15 |
| Rate limits | §10.1 and §11.15 |
| Anonymous attempt retention | 30 days |
| Export file TTL | 24 h |
| Scoring configuration | v1 (§13.2) |
| Category thresholds | Ready ≥ 70; Almost ≥ 50 |
| OSS policy | v1 (§11.5) |

---

## 21. Definition of Done and launch checklist

### 21.1 Definition of Done (each feature or pull request)

- [ ] The requirement IDs are referenced in the pull request. Acceptance tests (§17.2) for those IDs are written and passing.
- [ ] Every new server action or route has an entry in `authz.matrix.ts`. The matrix test passes, including the payload allowlist and ID-tampering cases.
- [ ] Inputs are validated with Zod. Fields set only by the server are not accepted from clients.
- [ ] Every sensitive mutation writes an audit entry.
- [ ] Loading, empty, error, stale and permission-denied states are implemented. The screen works at 390 px. axe reports no serious or critical issues.
- [ ] No private fields reach client components. DTOs come from projectors.
- [ ] Migrations follow expand/contract and are reviewed. Seeds are updated.
- [ ] Logs carry no personal data or secrets. Errors reach Sentry.
- [ ] Docs are updated (ADR, runbook or this plan) if behaviour or decisions changed.

### 21.2 Production launch checklist

**Decisions and data**
- [ ] OQ-01, OQ-02, OQ-03, OQ-15, OQ-22 and OQ-24 are resolved and recorded.
- [ ] Production domains are configured. The email sending domain passes SPF, DKIM and DMARC.
- [ ] Campus records, sessions, batches, sections and the year map are created in production. Official names are confirmed.
- [ ] Rosters are imported for every campus (dry-run reports reviewed). Activation emails are tested to real institutional inboxes.
- [ ] The Super Admin is bootstrapped with TOTP. Campus admins are assigned. Staff invites have been accepted.
- [ ] Scoring config v1 is activated. Assessment types are seeded. The OSS policy is reviewed by HQ.

**Security and privacy**
- [ ] The authz matrix covers 100% of actions and passes.
- [ ] The external pen-test (tenancy, IDOR, auth) is done and its findings are fixed.
- [ ] CSP, HSTS and the security headers are verified. No default credentials. Secrets are in the secret manager.
- [ ] An anonymous crawl of the site finds no student data (an automated crawler checks for known seed names and emails).
- [ ] The privacy notice and terms are published. Legal review is done (OQ-24).
- [ ] Runner (if 5b ships): the abuse suite is contained, egress is blocked (verified from inside the VM), and the version is ≥ 1.13.1.

**Reliability**
- [ ] PITR is on. The nightly logical backup works. A **restore drill** has completed within the RTO.
- [ ] Sentry, uptime monitors, job failure alerts and adapter canaries are live.
- [ ] Load test targets are met (§17.1).
- [ ] Runbooks are published (§18.5). An on-call owner is named.

**Product**
- [ ] Every acceptance criterion in §17.2 for MVP scope is green on staging with production-like data volumes.
- [ ] Public practice launch content meets the OQ-09 targets and has been reviewed for originality.
- [ ] Accessibility audit (automated and manual) and responsive QA are signed off.
- [ ] HQ, campus admins and a pilot group of students complete user acceptance testing. Feedback is triaged.

---

## Appendix A: Sources checked

Verified on 2026-11-27. Re-verify in Phase 0 spikes before any build depends on them.

**GitHub**
- REST search endpoints, including the 30 requests per minute limit and the 1,000-result cap: https://docs.github.com/en/rest/search/search
- GraphQL rate and query limits: https://docs.github.com/en/graphql/overview/rate-limits-and-query-limits-for-the-graphql-api
- Advanced issue search in the API (March 2025): https://github.blog/changelog/2025-03-06-github-issues-projects-api-support-for-issues-advanced-search-and-more/
- Improved issue search GA (April 2026): https://github.blog/changelog/2026-04-02-improved-search-for-github-issues-is-now-generally-available/
- `ContributionsCollection` in the GraphQL Users reference: https://docs.github.com/en/enterprise-server@3.19/graphql/reference/users

**Coding platforms**
- LeetCode Terms of Service, which prohibit crawling, scraping and reverse engineering: https://leetcode.com/terms
- An example community wrapper around LeetCode's undocumented GraphQL: https://github.com/JacobLinCool/LeetCode-Query
- Codeforces API help (1 request per 2 s): https://codeforces.com/apiHelp
- CodeChef API access discussion: https://discuss.codechef.com/t/access-to-codechef-api/27308
- GeeksforGeeks unofficial (scraper-based) API: https://github.com/arnoob16/GeeksForGeeksAPI
- HackerRank API listing, which covers the hiring API only: https://apis.io/providers/hackerrank/

**Opportunity sources**
- Adzuna developer overview: https://developer.adzuna.com/overview
- Adzuna terms, which require "Jobs by Adzuna" attribution: https://developer.adzuna.com/docs/terms_of_service
- Hackalist public JSON: https://github.com/Hackalist/Hackalist.github.io

**Code execution**
- Judge0: https://github.com/judge0/judge0
- Judge0 v1.13.1 security release: https://github.com/judge0/judge0/releases/tag/v1.13.1
- Tanto Security advisory: https://tantosec.com/blog/judge0/
- NVD entry for CVE-2024-29021: https://nvd.nist.gov/vuln/detail/CVE-2024-29021
- Piston API v2 docs: https://piston.readthedocs.io/en/latest/api-v2/

**Frameworks and libraries**
- Next.js 16 release (`proxy.ts`, Cache Components): https://nextjs.org/blog/next-16
- Auth.js joining Better Auth: https://better-auth.com/blog/authjs-joins-better-auth
- Prisma and Drizzle comparison: https://www.prisma.io/docs/orm/v7/more/comparisons/prisma-and-drizzle
- Background-job options in 2026 (background reading): https://upstash.com/blog/serverless-background-jobs-and-message-queues-every-major-option-in-2026
