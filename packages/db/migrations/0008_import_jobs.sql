CREATE TYPE "public"."import_job_kind" AS ENUM('students', 'academics', 'assessments');--> statement-breakpoint
CREATE TYPE "public"."import_job_status" AS ENUM('validated', 'confirmed', 'applied', 'failed', 'expired', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."import_row_action" AS ENUM('create', 'update', 'unchanged', 'reject');--> statement-breakpoint
CREATE TABLE "import_job" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" "import_job_kind" NOT NULL,
	"campus_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"file_name" text NOT NULL,
	"file_sha256" text NOT NULL,
	"status" "import_job_status" DEFAULT 'validated' NOT NULL,
	"summary" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"failure_reason" text,
	"confirmed_at" timestamp with time zone,
	"applied_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"retain_until" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "import_job_file_name_length_check" CHECK (char_length("import_job"."file_name") BETWEEN 1 AND 255),
	CONSTRAINT "import_job_file_sha256_format_check" CHECK ("import_job"."file_sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "import_job_summary_object_check" CHECK (jsonb_typeof("import_job"."summary") = 'object'),
	CONSTRAINT "import_job_expires_at_check" CHECK ("import_job"."expires_at" > "import_job"."created_at"),
	CONSTRAINT "import_job_retain_until_check" CHECK ("import_job"."retain_until" > "import_job"."created_at")
);
--> statement-breakpoint
CREATE TABLE "import_job_row" (
	"id" uuid PRIMARY KEY NOT NULL,
	"job_id" uuid NOT NULL,
	"row_no" integer NOT NULL,
	"action" "import_row_action" NOT NULL,
	"target_student_id" uuid,
	"errors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"parsed" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"diff" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "import_job_row_job_row_no_key" UNIQUE("job_id","row_no"),
	CONSTRAINT "import_job_row_row_no_check" CHECK ("import_job_row"."row_no" >= 1),
	CONSTRAINT "import_job_row_errors_array_check" CHECK (jsonb_typeof("import_job_row"."errors") = 'array'),
	CONSTRAINT "import_job_row_parsed_object_check" CHECK (jsonb_typeof("import_job_row"."parsed") = 'object'),
	CONSTRAINT "import_job_row_diff_array_check" CHECK (jsonb_typeof("import_job_row"."diff") = 'array')
);
--> statement-breakpoint
ALTER TABLE "import_job" ADD CONSTRAINT "import_job_campus_id_campus_id_fk" FOREIGN KEY ("campus_id") REFERENCES "public"."campus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_job" ADD CONSTRAINT "import_job_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_job_row" ADD CONSTRAINT "import_job_row_job_id_import_job_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."import_job"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_job_row" ADD CONSTRAINT "import_job_row_target_student_id_student_id_fk" FOREIGN KEY ("target_student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "import_job_campus_created_at_idx" ON "import_job" USING btree ("campus_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "import_job_created_by_idx" ON "import_job" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "import_job_retain_until_idx" ON "import_job" USING btree ("retain_until");--> statement-breakpoint
CREATE INDEX "import_job_row_job_action_idx" ON "import_job_row" USING btree ("job_id","action");--> statement-breakpoint
CREATE INDEX "import_job_row_target_student_idx" ON "import_job_row" USING btree ("target_student_id");