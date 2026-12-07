# Incident response

OQ-14 must name the incident lead, on-call operator, HQ communications contact and backup reviewer. Until those contacts and alert destinations are configured, operational acceptance is blocked.

1. Record UTC/IST start time, affected campuses/features, current release digest, request/job IDs and severity. Treat cross-campus disclosure, credential exposure or lost writes as urgent. Keep logs and exports private; do not paste student records, tokens or database URLs into public tickets.
2. Check external `/api/health` and `/api/ready`, worker heartbeat and final failures at `/hq/jobs`, database connectivity, resource exhaustion and the configured Sentry release. A healthy liveness endpoint does not prove DB readiness. Correlate UUID request/job IDs and generic error codes; do not turn on raw-body or SQL-parameter logging.
3. Contain the affected path. For a compromised credential, revoke it and follow [credential rotation](credential-rotation.md). For API failures, follow [platform breakage](platform-api-breakage.md). Pause imports or writes during suspected data corruption. Stopping the worker also delays mail, exports, synchronization and scheduled work; communicate that impact.
4. Record the proposed recovery and obtain the owner's deployment/data-operation instruction. Use [deploy rollback](deploy.md) only with a schema-compatible deployment, or [restore](restore.md) into a fresh instance. Preserve the current database and logs. Never force-push or run a production reset/seed command.
5. Verify readiness, representative login/TOTP, campus isolation, one background job and the affected business flow. Watch retry/backlog growth and duplicate mail. Record end time, confirmed data loss and remaining limitations before closing.
6. Produce a private incident timeline, root cause, recovery evidence and assigned follow-ups. Update the relevant runbook and schedule an access review after a security incident.

The deferred Judge0 runner is not deployed. A future runner compromise requires isolating and rebuilding that separate VM and rotating its token; this runbook does not invent a current runner service.
