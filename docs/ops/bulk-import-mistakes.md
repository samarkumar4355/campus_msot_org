# Bulk-import mistakes

Stop additional imports for the affected campus and record the import job ID, actor, exact timestamps, file hash and audit references. Keep the uploaded roster and row-error report in restricted storage. Do not delete the audit trail, retry the original file blindly, or edit scores directly.

Use the existing import preview and report to distinguish rejected rows from committed changes. The confirmation transaction is atomic, but activation emails are queued afterward and delivery is at-least-once; those external messages cannot be undone by rolling back a database. Identify invitations already sent before resuming work.

For a small correction, have the authorized campus/HQ role submit a reviewed corrective CSV or use the existing audited editor. Observe campus ownership, immutable identity fields, empty-cell preservation and explicit `__CLEAR__` semantics; preview every correction. HQ-only academic columns remain forbidden to campus admins. Compare before/after records and retain the correction job ID.

For broad corruption, request a recovery decision from the incident lead. Restore the chosen recovery point into a fresh isolated database using [restore.md](restore.md), inspect row counts and a sample, and reconcile legitimate writes made after that point. There is no automatic audit-replay or universal import-undo command. Do not promote a restored DB until the owner accepts the lost-write window and approves cutover.

After recovery, verify roster counts by campus/batch, active enrolments, activation state, academic history, profile visibility and pending jobs. Notify only affected users through an explicitly authorized communication channel. Record the cause and add the relevant preview/check to the next import procedure.
