-- Stop application instances before this one-way backfill, then deploy the hashed-session adapter.
-- Existing signed cookies remain valid: the adapter hashes their original token on lookup.
UPDATE "session"
SET "token" = 'sha256:' || encode(sha256(convert_to("token", 'UTF8')), 'hex')
WHERE "token" !~ '^sha256:[a-f0-9]{64}$';
-- Recovery: retain the digests and deploy a corrected hash-aware application. A downgrade to the
-- plaintext adapter requires expiring/revoking sessions and re-authentication; hashes are irreversible.
