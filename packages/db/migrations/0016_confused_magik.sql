CREATE TABLE "gh_owner" (
	"id" uuid PRIMARY KEY NOT NULL,
	"github_id" text NOT NULL,
	"login" text NOT NULL,
	"type" text NOT NULL,
	"html_url" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gh_owner_type_check" CHECK ("gh_owner"."type" IN ('User', 'Organization'))
);
--> statement-breakpoint
CREATE TABLE "gh_pull_request" (
	"id" uuid PRIMARY KEY NOT NULL,
	"github_id" text NOT NULL,
	"node_id" text NOT NULL,
	"repository_id" uuid NOT NULL,
	"external_account_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"author_github_id" text NOT NULL,
	"author_login" text NOT NULL,
	"author_is_bot" boolean DEFAULT false NOT NULL,
	"number" integer NOT NULL,
	"title" text NOT NULL,
	"html_url" text NOT NULL,
	"state" text NOT NULL,
	"merged_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"gh_created_at" timestamp with time zone NOT NULL,
	"gh_updated_at" timestamp with time zone NOT NULL,
	"is_draft" boolean NOT NULL,
	"labels" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"qualifying" boolean DEFAULT false NOT NULL,
	"disqualify_reason" text,
	"disqualified_by" uuid,
	"admin_reason" text,
	"last_synced_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gh_pull_request_state_check" CHECK ("gh_pull_request"."state" IN ('open', 'closed')),
	CONSTRAINT "gh_pull_request_reason_check" CHECK ("gh_pull_request"."disqualify_reason" IS NULL OR "gh_pull_request"."disqualify_reason" IN ('self_owned','bot','excluded_owner','spam_label','before_window','admin_disqualified')),
	CONSTRAINT "gh_pull_request_override_check" CHECK (("gh_pull_request"."disqualified_by" IS NULL AND "gh_pull_request"."admin_reason" IS NULL) OR ("gh_pull_request"."disqualified_by" IS NOT NULL AND char_length(trim("gh_pull_request"."admin_reason")) BETWEEN 1 AND 500))
);
--> statement-breakpoint
CREATE TABLE "gh_repository" (
	"id" uuid PRIMARY KEY NOT NULL,
	"github_id" text NOT NULL,
	"owner_id" uuid NOT NULL,
	"full_name" text NOT NULL,
	"is_fork" boolean NOT NULL,
	"is_private" boolean DEFAULT false NOT NULL,
	"html_url" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gh_repository_public_check" CHECK (NOT "gh_repository"."is_private")
);
--> statement-breakpoint
CREATE TABLE "github_activity_current" (
	"student_id" uuid PRIMARY KEY NOT NULL,
	"contributions_365d" integer NOT NULL,
	"restricted_contributions_365d" integer NOT NULL,
	"as_of" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "github_oauth_state" (
	"state_hash" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"code_verifier" text NOT NULL,
	"return_path" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "oss_metrics_current" (
	"student_id" uuid PRIMARY KEY NOT NULL,
	"total_qualifying" integer NOT NULL,
	"open" integer NOT NULL,
	"merged" integer NOT NULL,
	"closed_unmerged" integer NOT NULL,
	"repos_count" integer NOT NULL,
	"orgs_count" integer NOT NULL,
	"merged_external_verified" integer NOT NULL,
	"last_pr_at" timestamp with time zone,
	"as_of" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "oss_policy_version" (
	"id" uuid PRIMARY KEY NOT NULL,
	"rules" jsonb NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "gh_pull_request" ADD CONSTRAINT "gh_pull_request_repository_id_gh_repository_id_fk" FOREIGN KEY ("repository_id") REFERENCES "public"."gh_repository"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gh_pull_request" ADD CONSTRAINT "gh_pull_request_external_account_id_external_account_id_fk" FOREIGN KEY ("external_account_id") REFERENCES "public"."external_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gh_pull_request" ADD CONSTRAINT "gh_pull_request_student_id_student_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gh_pull_request" ADD CONSTRAINT "gh_pull_request_disqualified_by_user_id_fk" FOREIGN KEY ("disqualified_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gh_repository" ADD CONSTRAINT "gh_repository_owner_id_gh_owner_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."gh_owner"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "github_activity_current" ADD CONSTRAINT "github_activity_current_student_id_student_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "github_oauth_state" ADD CONSTRAINT "github_oauth_state_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "github_oauth_state" ADD CONSTRAINT "github_oauth_state_session_id_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "github_oauth_state" ADD CONSTRAINT "github_oauth_state_student_id_student_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oss_metrics_current" ADD CONSTRAINT "oss_metrics_current_student_id_student_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oss_policy_version" ADD CONSTRAINT "oss_policy_version_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "gh_owner_github_id_idx" ON "gh_owner" USING btree ("github_id");--> statement-breakpoint
CREATE UNIQUE INDEX "gh_pull_request_github_id_idx" ON "gh_pull_request" USING btree ("github_id");--> statement-breakpoint
CREATE INDEX "gh_pull_request_student_qualifying_merged_idx" ON "gh_pull_request" USING btree ("student_id","qualifying","merged_at");--> statement-breakpoint
CREATE INDEX "gh_pull_request_repository_idx" ON "gh_pull_request" USING btree ("repository_id");--> statement-breakpoint
CREATE UNIQUE INDEX "gh_repository_github_id_idx" ON "gh_repository" USING btree ("github_id");--> statement-breakpoint
CREATE INDEX "github_oauth_state_expiry_idx" ON "github_oauth_state" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "oss_metrics_merged_idx" ON "oss_metrics_current" USING btree ("merged");--> statement-breakpoint
CREATE INDEX "oss_metrics_total_idx" ON "oss_metrics_current" USING btree ("total_qualifying");--> statement-breakpoint
CREATE INDEX "oss_metrics_open_idx" ON "oss_metrics_current" USING btree ("open");--> statement-breakpoint
CREATE INDEX "oss_metrics_closed_idx" ON "oss_metrics_current" USING btree ("closed_unmerged");--> statement-breakpoint
CREATE UNIQUE INDEX "oss_policy_one_active_idx" ON "oss_policy_version" USING btree ("active") WHERE "oss_policy_version"."active";