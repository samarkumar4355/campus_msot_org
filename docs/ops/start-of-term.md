# Start-of-term checklist

HQ owns the academic structure and year map; campus administrators own their authorized roster operations. OQ-14 must identify the term coordinator and snapshot-schedule owner. Before starting, take and verify a recovery point, confirm production email domains/provider delivery, and preserve the previous term's reporting context.

1. In `/hq/campuses`, create or select the academic session, then open the relevant campus to review batches, sections and the session-to-year-of-study map. Confirm the map with academic staff; do not infer year from admission date or overwrite prior session mappings.
2. Review campus-admin/officer grants and expiry, staffing changes and TOTP access. Remove access through the audited administration flow; do not share HQ accounts.
3. Obtain the approved campus roster format. Preview a small DEMO-equivalent sample in staging, then use the production roster import preview with the authorized actor. Review duplicate rolls/emails, campus boundaries, batch/section resolution and proposed activation messages before confirmation.
4. Check all preview errors and counts. Confirm only the reviewed import. Inspect its final report and activation jobs, then verify representative invitations and enrolments. No `db:seed:dev` or reset command belongs in this procedure.
5. HQ reviews academic/assessment configuration, dated import rules and current readiness configuration. Preserve historical marks, maxima, scoring versions and immutable snapshots; never change formulas to make a dashboard look complete.
6. Verify directory/programming/readiness cohort filters and campus selection, stale/missing data labels, a scoped report and a PDF export. Schedule the agreed snapshot reminder and the next restore/access-review dates under the named owners.
7. Record the session, campus, batch/map changes, import job IDs, counts, reviewers and outstanding errors in a restricted term-change record. Escalate discrepancies before users depend on the new cohort reports.
