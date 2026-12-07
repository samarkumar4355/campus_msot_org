CREATE TABLE "achievement" (
	"work_item_id" uuid PRIMARY KEY NOT NULL,
	"description" text NOT NULL,
	"issuer" text NOT NULL,
	"event_name" text NOT NULL,
	"achieved_on" date NOT NULL,
	"result_rank" text NOT NULL,
	"category" text NOT NULL,
	"proof_url" text NOT NULL,
	"related_url" text
);
--> statement-breakpoint
CREATE TABLE "certificate" (
	"work_item_id" uuid PRIMARY KEY NOT NULL,
	"issuer" text NOT NULL,
	"area" text NOT NULL,
	"grade" text,
	"issued_on" date NOT NULL,
	"credential_id" text,
	"verification_url" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hackathon_entry" (
	"work_item_id" uuid PRIMARY KEY NOT NULL,
	"event_name" text NOT NULL,
	"organiser" text NOT NULL,
	"level" text NOT NULL,
	"result" text NOT NULL,
	"event_date" date NOT NULL,
	"proof_url" text NOT NULL,
	"project_work_item_id" uuid,
	CONSTRAINT "hackathon_level_check" CHECK ("hackathon_entry"."level" IN ('college','state','national','international')),
	CONSTRAINT "hackathon_result_check" CHECK ("hackathon_entry"."result" IN ('participant','finalist','winner'))
);
--> statement-breakpoint
CREATE TABLE "oss_evidence" (
	"work_item_id" uuid PRIMARY KEY NOT NULL,
	"pr_url" text NOT NULL,
	"forge" text NOT NULL,
	"gh_pull_request_id" uuid,
	CONSTRAINT "oss_evidence_forge_check" CHECK ("oss_evidence"."forge" IN ('github','gitlab','other'))
);
--> statement-breakpoint
CREATE TABLE "oss_program" (
	"work_item_id" uuid PRIMARY KEY NOT NULL,
	"program" text NOT NULL,
	"year" integer NOT NULL,
	"org" text NOT NULL,
	"proof_url" text NOT NULL,
	CONSTRAINT "oss_program_program_check" CHECK ("oss_program"."program" IN ('gsoc','lfx','outreachy','mlh_fellowship','other'))
);
--> statement-breakpoint
CREATE TABLE "project" (
	"work_item_id" uuid PRIMARY KEY NOT NULL,
	"short_desc" text NOT NULL,
	"long_desc" text NOT NULL,
	"category" text NOT NULL,
	"role" text NOT NULL,
	"tech_tags" text[] NOT NULL,
	"live_url" text NOT NULL,
	"repo_url" text,
	"demo_video_url" text,
	"has_real_users" boolean DEFAULT false NOT NULL,
	"real_users_evidence" text,
	"team" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"started_on" date,
	"completed_on" date,
	CONSTRAINT "project_live_url_https_check" CHECK ("project"."live_url" ~ '^https://'),
	CONSTRAINT "project_short_desc_check" CHECK (char_length("project"."short_desc") <= 160),
	CONSTRAINT "project_long_desc_check" CHECK (char_length("project"."long_desc") <= 4000),
	CONSTRAINT "project_tech_tags_check" CHECK (cardinality("project"."tech_tags") <= 15),
	CONSTRAINT "project_category_check" CHECK ("project"."category" IN ('personal','group','academic','client','startup','other')),
	CONSTRAINT "project_dates_check" CHECK ("project"."completed_on" IS NULL OR "project"."started_on" IS NULL OR "project"."completed_on" >= "project"."started_on")
);
--> statement-breakpoint
CREATE TABLE "work_item" (
	"id" uuid PRIMARY KEY NOT NULL,
	"student_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"title" text NOT NULL,
	"submitted_at" timestamp with time zone,
	"verified_at" timestamp with time zone,
	"supersedes_id" uuid,
	"deleted_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_item_kind_check" CHECK ("work_item"."kind" IN ('project','achievement','certificate','hackathon','oss_evidence','oss_program')),
	CONSTRAINT "work_item_status_check" CHECK ("work_item"."status" IN ('draft','pending','verified','rejected','correction_pending')),
	CONSTRAINT "work_item_version_check" CHECK ("work_item"."version" > 0),
	CONSTRAINT "work_item_title_check" CHECK (char_length(trim("work_item"."title")) > 0),
	CONSTRAINT "work_item_supersedes_check" CHECK ("work_item"."supersedes_id" IS DISTINCT FROM "work_item"."id")
);
--> statement-breakpoint
CREATE TABLE "work_review" (
	"id" uuid PRIMARY KEY NOT NULL,
	"work_item_id" uuid NOT NULL,
	"item_version" integer NOT NULL,
	"reviewer_user_id" uuid NOT NULL,
	"decision" text NOT NULL,
	"mentor_rating" smallint,
	"live_link_ok" boolean,
	"real_users_confirmed" boolean,
	"certificate_checked" boolean,
	"student_reason" text,
	"private_note" text,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_review_decision_check" CHECK ("work_review"."decision" IN ('verified','rejected')),
	CONSTRAINT "work_review_rating_check" CHECK ("work_review"."mentor_rating" BETWEEN 1 AND 5),
	CONSTRAINT "work_review_reason_check" CHECK ("work_review"."decision" <> 'rejected' OR ("work_review"."student_reason" IS NOT NULL AND char_length(trim("work_review"."student_reason")) > 0))
);
--> statement-breakpoint
ALTER TABLE "achievement" ADD CONSTRAINT "achievement_work_item_id_work_item_id_fk" FOREIGN KEY ("work_item_id") REFERENCES "public"."work_item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificate" ADD CONSTRAINT "certificate_work_item_id_work_item_id_fk" FOREIGN KEY ("work_item_id") REFERENCES "public"."work_item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hackathon_entry" ADD CONSTRAINT "hackathon_entry_work_item_id_work_item_id_fk" FOREIGN KEY ("work_item_id") REFERENCES "public"."work_item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hackathon_entry" ADD CONSTRAINT "hackathon_entry_project_work_item_id_project_work_item_id_fk" FOREIGN KEY ("project_work_item_id") REFERENCES "public"."project"("work_item_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oss_evidence" ADD CONSTRAINT "oss_evidence_work_item_id_work_item_id_fk" FOREIGN KEY ("work_item_id") REFERENCES "public"."work_item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oss_evidence" ADD CONSTRAINT "oss_evidence_gh_pull_request_id_gh_pull_request_id_fk" FOREIGN KEY ("gh_pull_request_id") REFERENCES "public"."gh_pull_request"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oss_program" ADD CONSTRAINT "oss_program_work_item_id_work_item_id_fk" FOREIGN KEY ("work_item_id") REFERENCES "public"."work_item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_work_item_id_work_item_id_fk" FOREIGN KEY ("work_item_id") REFERENCES "public"."work_item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_item" ADD CONSTRAINT "work_item_student_id_student_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_item" ADD CONSTRAINT "work_item_campus_id_campus_id_fk" FOREIGN KEY ("campus_id") REFERENCES "public"."campus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_item" ADD CONSTRAINT "work_item_supersedes_id_work_item_id_fk" FOREIGN KEY ("supersedes_id") REFERENCES "public"."work_item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_review" ADD CONSTRAINT "work_review_work_item_id_work_item_id_fk" FOREIGN KEY ("work_item_id") REFERENCES "public"."work_item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_review" ADD CONSTRAINT "work_review_reviewer_user_id_user_id_fk" FOREIGN KEY ("reviewer_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "work_item_queue_idx" ON "work_item" USING btree ("campus_id","status","submitted_at");--> statement-breakpoint
CREATE INDEX "work_item_student_kind_status_idx" ON "work_item" USING btree ("student_id","kind","status");--> statement-breakpoint
CREATE UNIQUE INDEX "work_item_one_correction_idx" ON "work_item" USING btree ("supersedes_id") WHERE "work_item"."deleted_at" IS NULL AND "work_item"."archived_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "work_review_item_version_idx" ON "work_review" USING btree ("work_item_id","item_version");--> statement-breakpoint
CREATE FUNCTION enforce_work_item_owner() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner_campus uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.student_id, NEW.kind, NEW.supersedes_id) IS DISTINCT FROM (OLD.student_id, OLD.kind, OLD.supersedes_id) THEN
    RAISE EXCEPTION 'Work ownership, kind and correction parent are immutable' USING ERRCODE = '23514';
  END IF;
  SELECT campus_id INTO STRICT owner_campus FROM student WHERE id = NEW.student_id FOR UPDATE;
  NEW.campus_id := owner_campus;
  IF TG_OP = 'INSERT' AND NEW.supersedes_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM work_item WHERE id = NEW.supersedes_id AND student_id = NEW.student_id
    AND kind = NEW.kind AND status = 'verified' AND deleted_at IS NULL AND archived_at IS NULL AND version < NEW.version
  ) THEN
    RAISE EXCEPTION 'Correction must replace the same owner and kind of verified item' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER work_item_owner_guard BEFORE INSERT OR UPDATE ON work_item FOR EACH ROW EXECUTE FUNCTION enforce_work_item_owner();
--> statement-breakpoint
CREATE TRIGGER work_item_set_updated_at BEFORE UPDATE ON work_item FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE FUNCTION transfer_work_campus() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.campus_id IS DISTINCT FROM OLD.campus_id THEN
    UPDATE work_item SET campus_id = NEW.campus_id WHERE student_id = NEW.id;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER student_transfer_work AFTER UPDATE OF campus_id ON student FOR EACH ROW EXECUTE FUNCTION transfer_work_campus();
--> statement-breakpoint
CREATE FUNCTION enforce_work_kind() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM work_item WHERE id = NEW.work_item_id AND kind = TG_ARGV[0]) THEN
    RAISE EXCEPTION 'Work subtype must match item kind' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER project_kind_guard BEFORE INSERT OR UPDATE ON project FOR EACH ROW EXECUTE FUNCTION enforce_work_kind('project');
CREATE TRIGGER achievement_kind_guard BEFORE INSERT OR UPDATE ON achievement FOR EACH ROW EXECUTE FUNCTION enforce_work_kind('achievement');
CREATE TRIGGER certificate_kind_guard BEFORE INSERT OR UPDATE ON certificate FOR EACH ROW EXECUTE FUNCTION enforce_work_kind('certificate');
CREATE TRIGGER hackathon_kind_guard BEFORE INSERT OR UPDATE ON hackathon_entry FOR EACH ROW EXECUTE FUNCTION enforce_work_kind('hackathon');
CREATE TRIGGER oss_evidence_kind_guard BEFORE INSERT OR UPDATE ON oss_evidence FOR EACH ROW EXECUTE FUNCTION enforce_work_kind('oss_evidence');
CREATE TRIGGER oss_program_kind_guard BEFORE INSERT OR UPDATE ON oss_program FOR EACH ROW EXECUTE FUNCTION enforce_work_kind('oss_program');
--> statement-breakpoint
CREATE FUNCTION enforce_work_reviewer() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner_user uuid; current_version integer; current_status text; unavailable boolean;
BEGIN
  SELECT s.user_id, w.version, w.status, (w.deleted_at IS NOT NULL OR w.archived_at IS NOT NULL)
  INTO owner_user, current_version, current_status, unavailable
  FROM work_item w JOIN student s ON s.id = w.student_id WHERE w.id = NEW.work_item_id;
  IF owner_user = NEW.reviewer_user_id THEN
    RAISE EXCEPTION 'Reviewer cannot be the owner' USING ERRCODE = '23514', CONSTRAINT = 'work_review_not_owner';
  END IF;
  IF current_version IS DISTINCT FROM NEW.item_version OR current_status NOT IN ('pending','correction_pending') OR unavailable THEN
    RAISE EXCEPTION 'Review must target the current submitted version' USING ERRCODE = '23514', CONSTRAINT = 'work_review_current_version';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER work_review_owner_guard BEFORE INSERT OR UPDATE ON work_review FOR EACH ROW EXECUTE FUNCTION enforce_work_reviewer();
