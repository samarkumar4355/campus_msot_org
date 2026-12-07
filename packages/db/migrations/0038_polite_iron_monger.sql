CREATE TABLE "export_job" (
	"id" uuid PRIMARY KEY NOT NULL,
	"requested_by" uuid NOT NULL,
	"list_key" text NOT NULL,
	"format" text DEFAULT 'pdf' NOT NULL,
	"filters" jsonb NOT NULL,
	"scope" jsonb NOT NULL,
	"columns" jsonb NOT NULL,
	"row_count" integer NOT NULL,
	"contains_sensitive" boolean NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"document" jsonb,
	"file" "bytea",
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "export_job_format_check" CHECK ("export_job"."format" IN ('csv', 'pdf')),
	CONSTRAINT "export_job_status_check" CHECK ("export_job"."status" IN ('queued','running','ready','failed','expired')),
	CONSTRAINT "export_job_row_count_check" CHECK ("export_job"."row_count" >= 0),
	CONSTRAINT "export_job_expiry_check" CHECK ("export_job"."expires_at" > "export_job"."created_at"),
	CONSTRAINT "export_job_ready_file_check" CHECK (("export_job"."status" = 'ready') = ("export_job"."file" IS NOT NULL)),
	CONSTRAINT "export_job_document_check" CHECK (("export_job"."status" IN ('queued','running')) = ("export_job"."document" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "export_job" ADD CONSTRAINT "export_job_requested_by_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "export_job_requester_created_idx" ON "export_job" USING btree ("requested_by","created_at");--> statement-breakpoint
CREATE INDEX "export_job_expiry_idx" ON "export_job" USING btree ("expires_at");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON export_job TO campus_app;
CREATE TRIGGER export_job_set_updated_at BEFORE UPDATE ON export_job FOR EACH ROW EXECUTE FUNCTION set_updated_at();
-- Additive recovery: roll back application code only; retain jobs until expiry and purge bytes.
