-- 0007 (Phase 7, Prompt 7.4): allow an explicit "*." prefix on allowed_email_domain.domain so HQ can
-- allow every subdomain of a domain. Expand-only: every existing row still satisfies the new check.
-- Rollback: delete or rewrite rows whose domain starts with "*.", then restore the 0001 check (the
-- same pattern without the optional "(\*\.)?" prefix).
ALTER TABLE "allowed_email_domain" DROP CONSTRAINT "allowed_email_domain_format_check";--> statement-breakpoint
ALTER TABLE "allowed_email_domain" ADD CONSTRAINT "allowed_email_domain_format_check" CHECK (("allowed_email_domain"."domain")::text ~ '^(\*\.)?[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$');