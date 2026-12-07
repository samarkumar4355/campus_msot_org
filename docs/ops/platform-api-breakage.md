# Platform API breakage and manual operation

Inspect `/hq/jobs` for adapter health, the last successful canary, queue failures and worker heartbeat. Preserve the last good statistics and their freshness labels. A network/auth/rate-limit failure must not replace them with zeros or invented values. Check the provider's official status and contract using public canary profiles, not student data.

LeetCode, CodeChef and GeeksforGeeks already use manual submissions: students enter supported metrics and evidence through `/app/me/profile`; authorized staff review them through the verification flow. Require the existing source labels, evidence and audited decisions. Pending/self-reported values must not be presented as verified. Keep the existing stale thresholds and scoring formulas.

Codeforces and GitHub have live adapters. This application has no general operator UI switch that converts those adapters into the three-platform manual-stats schema. During their outages, retain last-good/stale or unavailable state, record support evidence privately, and do not manually patch their computed metrics or claim a working manual import. If traffic must be stopped, operations must use the selected host's approved egress/worker controls; pausing the entire worker also pauses mail and exports. A provider-specific selective pause mechanism is not configured while OQ-15 is missing.

For credential failures, rotate the affected credential through [credential-rotation.md](credential-rotation.md). For contract changes, capture a sanitized public fixture, fix the adapter and run its contract/integration tests before release. Do not enable automated LeetCode/CodeChef adapters without the separate OQ-06 approval.

After recovery, run the public canary and a controlled retry via the existing HQ job tooling. Verify that success timestamps, queued work, source labels and last-good values behave correctly; monitor rate limits before normal cadence resumes. Document which platforms remained manual and which live service checks actually passed.
