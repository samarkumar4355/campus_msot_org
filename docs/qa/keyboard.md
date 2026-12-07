# Keyboard walkthrough

Use a local disposable DEMO database and Chromium. Repeat at desktop and 390 px where indicated.
Start with the mouse parked outside the page. Use Tab, Shift+Tab, Enter, Space, arrow keys and
Escape. Each focused control must have a visible outline, remain visible when scrolled, and have
a useful accessible name. Record browser, viewport, date, result and defect for each flow.

This is the manual checklist. `e2e/hardening.spec.ts` also performs the specified key sequences
through browser keyboard input, with focus/validation assertions. That automated walkthrough
does not constitute a human NVDA or VoiceOver pass; those remain launch checks in plan.md §15.3.

| Flow                | Manual steps and expected result                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Activation          | On a valid DEMO activation link, Tab to the skip link and press Enter: focus lands on main content. Tab through roll, password and confirmation in order. Submit empty fields: an error summary appears and inputs link to their errors. Follow an error link, correct the form and activate a disposable roster student. Confirm onboarding opens. The successful activation transaction is also covered by `activation.spec.ts`. |
| Onboarding          | From an incomplete student's session, Tab through required links to Save and continue; Enter opens step 2. Reach optional fields and Skip for now; Enter opens the preview. Reach Back and Finish. No trap or hidden focus. Successful finish is covered by `onboarding.spec.ts`; the hardening walkthrough stops before finishing to retain its incomplete fixture.                                                               |
| My Work             | Reach Add project and every field without a pointer. Submit an incomplete project; the error summary and invalid fields are visible and linked. Reach Back to My Work and return with Enter. Existing work E2E covers valid draft/submission transactions.                                                                                                                                                                         |
| Verification queue  | As a campus manager, Tab to the DEMO pending item's link; Enter opens its review panel. Reach rubric, decision fields, student-visible reason and private note, then Preview, Verify and Reject. Shift+Tab reverses that order. The walkthrough leaves the decision unchanged; work E2E covers persisted decisions and notification.                                                                                               |
| Marks grid          | As HQ, reach the first DEMO row. Enter 10th %, Tab to 12th %, ArrowRight to CGPA. An out-of-range value sets `aria-invalid` and disables Review changes; correct it. Open Review changes with Enter. Tab repeatedly stays inside its dialog. Escape closes it and returns focus to Review changes. `academics.spec.ts` additionally verifies keyboard save, DB values, audit and history.                                          |
| Leaderboards        | Reach the ranking metric select with Tab; choose another metric with native select keys or typeahead, reach Apply filters and submit with Enter. The URL and selected metric update. The headless macOS walkthrough types `m` to choose Max rating and verifies the value before submitting. Check sort controls and pagination on a populated member leaderboard; existing programming E2E checks ordering and pinned rows.       |
| Opportunity filters | At 390 px, reach Filters with Tab; Enter opens the sheet. Reach Keyword, enter a value, then Apply filters with Enter. The URL updates. Reopen: the value persists. Enter on Filters closes the sheet. Continue tabbing to cards, bookmarks and bottom navigation; focus must remain visible.                                                                                                                                      |

For dialogs and drawers, also check Escape, forward/reverse focus cycling and focus restoration.
The manifest suite scans the intercepted student-profile dialog as well as full profile pages.
Do not count a redirect, 404, a disabled control, or a missing fixture as a completed walkthrough.

On 2026-12-04, the focused Chromium keyboard/MFA run passed 8/8 in 33.2 seconds, including all
seven keyboard journeys above. Final full-suite evidence is recorded in the Phase 24.4 report.
Unperformed human-only steps above are instructions, not claimed test results.
