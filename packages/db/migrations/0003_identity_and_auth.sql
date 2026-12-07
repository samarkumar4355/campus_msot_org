CREATE TYPE "public"."activation_token_purpose" AS ENUM('student_activation', 'staff_invite', 'set_password');--> statement-breakpoint
CREATE TYPE "public"."admin_title" AS ENUM('campus_manager', 'faculty_coordinator', 'president', 'vice_president', 'other');--> statement-breakpoint
CREATE TYPE "public"."grant_role" AS ENUM('campus_admin', 'super_admin', 'content_editor');--> statement-breakpoint
CREATE TYPE "public"."user_status" AS ENUM('active', 'disabled');--> statement-breakpoint
CREATE TABLE "account" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_provider_account_key" UNIQUE("provider_id","account_id")
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" uuid PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" uuid NOT NULL,
	"last_active_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_token_key" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "two_factor" (
	"id" uuid PRIMARY KEY NOT NULL,
	"secret" text NOT NULL,
	"backup_codes" text NOT NULL,
	"user_id" uuid NOT NULL,
	"verified" boolean DEFAULT true NOT NULL,
	"failed_verification_count" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "two_factor_user_id_key" UNIQUE("user_id"),
	CONSTRAINT "two_factor_failed_verification_count_check" CHECK ("two_factor"."failed_verification_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" "citext" NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"status" "user_status" DEFAULT 'active' NOT NULL,
	"two_factor_enabled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_key" UNIQUE("email"),
	CONSTRAINT "user_name_length_check" CHECK (char_length("user"."name") BETWEEN 1 AND 200),
	CONSTRAINT "user_email_format_check" CHECK (("user"."email")::text ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" uuid PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "activation_token" (
	"id" uuid PRIMARY KEY NOT NULL,
	"purpose" "activation_token_purpose" NOT NULL,
	"token_hash" text NOT NULL,
	"student_id" uuid,
	"user_id" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "activation_token_token_hash_key" UNIQUE("token_hash"),
	CONSTRAINT "activation_token_token_hash_format_check" CHECK ("activation_token"."token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "activation_token_subject_check" CHECK (("activation_token"."purpose" = 'student_activation') = ("activation_token"."student_id" IS NOT NULL) AND ("activation_token"."purpose" = 'student_activation') = ("activation_token"."user_id" IS NULL)),
	CONSTRAINT "activation_token_attempts_check" CHECK ("activation_token"."attempts" >= 0)
);
--> statement-breakpoint
CREATE TABLE "role_assignment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "grant_role" NOT NULL,
	"campus_id" uuid,
	"title" "admin_title",
	"granted_by" uuid,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_by" uuid,
	"revoked_at" timestamp with time zone,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "role_assignment_campus_scope_check" CHECK (("role_assignment"."role" = 'campus_admin') = ("role_assignment"."campus_id" IS NOT NULL)),
	CONSTRAINT "role_assignment_title_check" CHECK (("role_assignment"."role" = 'campus_admin') = ("role_assignment"."title" IS NOT NULL)),
	CONSTRAINT "role_assignment_revocation_check" CHECK (("role_assignment"."revoked_by" IS NULL OR "role_assignment"."revoked_at" IS NOT NULL) AND ("role_assignment"."revoked_at" IS NULL OR "role_assignment"."revoked_at" >= "role_assignment"."granted_at")),
	CONSTRAINT "role_assignment_reason_length_check" CHECK (char_length("role_assignment"."reason") <= 500)
);
--> statement-breakpoint
ALTER TABLE "student" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "two_factor" ADD CONSTRAINT "two_factor_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activation_token" ADD CONSTRAINT "activation_token_student_id_student_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activation_token" ADD CONSTRAINT "activation_token_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_assignment" ADD CONSTRAINT "role_assignment_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_assignment" ADD CONSTRAINT "role_assignment_campus_id_campus_id_fk" FOREIGN KEY ("campus_id") REFERENCES "public"."campus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_assignment" ADD CONSTRAINT "role_assignment_granted_by_user_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_assignment" ADD CONSTRAINT "role_assignment_revoked_by_user_id_fk" FOREIGN KEY ("revoked_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_user_id_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "session_user_id_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "session_expires_at_idx" ON "session" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "verification_expires_at_idx" ON "verification" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "activation_token_student_id_idx" ON "activation_token" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX "activation_token_user_id_idx" ON "activation_token" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "role_assignment_one_active_campus_admin_idx" ON "role_assignment" USING btree ("user_id") WHERE "role_assignment"."role" = 'campus_admin' AND "role_assignment"."revoked_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "role_assignment_active_user_role_idx" ON "role_assignment" USING btree ("user_id","role") WHERE "role_assignment"."revoked_at" IS NULL;--> statement-breakpoint
CREATE INDEX "role_assignment_campus_id_idx" ON "role_assignment" USING btree ("campus_id") WHERE "role_assignment"."revoked_at" IS NULL;--> statement-breakpoint
ALTER TABLE "system_setting" ADD CONSTRAINT "system_setting_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student" ADD CONSTRAINT "student_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student" ADD CONSTRAINT "student_user_id_key" UNIQUE("user_id");