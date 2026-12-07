CREATE TABLE "readiness_snapshot" (
	"id" uuid PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"taken_at" timestamp with time zone,
	"taken_by" uuid NOT NULL,
	"config_version_id" uuid NOT NULL,
	"note" text,
	"hidden_at" timestamp with time zone,
	"hidden_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "readiness_snapshot_label_check" CHECK ("readiness_snapshot"."label" ~ '^[0-9]{4}-Q[1-4]$'),
	CONSTRAINT "readiness_snapshot_status_check" CHECK ("readiness_snapshot"."status" IN ('running', 'complete', 'failed')),
	CONSTRAINT "readiness_snapshot_note_length_check" CHECK (char_length("readiness_snapshot"."note") <= 1000)
);
--> statement-breakpoint
CREATE TABLE "readiness_snapshot_row" (
	"snapshot_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"section_id" uuid,
	"config_version_id" uuid NOT NULL,
	"total" numeric(5, 1) NOT NULL,
	"academics" numeric(4, 1) NOT NULL,
	"dsa" numeric(4, 1) NOT NULL,
	"projects_github" numeric(4, 1) NOT NULL,
	"cs_fundamentals" numeric(4, 1) NOT NULL,
	"open_source" numeric(4, 1) NOT NULL,
	"hackathons" numeric(4, 1) NOT NULL,
	"communication_aptitude" numeric(4, 1) NOT NULL,
	"category" text NOT NULL,
	"batch_rank" integer,
	"batch_size" integer,
	"campus_rank" integer,
	"campus_size" integer,
	"msot_rank" integer,
	"msot_size" integer,
	"msot_year_rank" integer,
	CONSTRAINT "readiness_snapshot_row_snapshot_id_student_id_pk" PRIMARY KEY("snapshot_id","student_id")
);
--> statement-breakpoint
ALTER TABLE "readiness_snapshot" ADD CONSTRAINT "readiness_snapshot_taken_by_user_id_fk" FOREIGN KEY ("taken_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "readiness_snapshot" ADD CONSTRAINT "readiness_snapshot_config_version_id_scoring_config_version_id_fk" FOREIGN KEY ("config_version_id") REFERENCES "public"."scoring_config_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "readiness_snapshot" ADD CONSTRAINT "readiness_snapshot_hidden_by_user_id_fk" FOREIGN KEY ("hidden_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "readiness_snapshot_row" ADD CONSTRAINT "readiness_snapshot_row_snapshot_id_readiness_snapshot_id_fk" FOREIGN KEY ("snapshot_id") REFERENCES "public"."readiness_snapshot"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "readiness_snapshot_row" ADD CONSTRAINT "readiness_snapshot_row_student_id_student_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "readiness_snapshot_row" ADD CONSTRAINT "readiness_snapshot_row_campus_id_campus_id_fk" FOREIGN KEY ("campus_id") REFERENCES "public"."campus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "readiness_snapshot_row" ADD CONSTRAINT "readiness_snapshot_row_batch_id_batch_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batch"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "readiness_snapshot_row" ADD CONSTRAINT "readiness_snapshot_row_section_id_section_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."section"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "readiness_snapshot_row" ADD CONSTRAINT "readiness_snapshot_row_config_version_id_scoring_config_version_id_fk" FOREIGN KEY ("config_version_id") REFERENCES "public"."scoring_config_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "readiness_snapshot_label_key" ON "readiness_snapshot" USING btree ("label");--> statement-breakpoint
CREATE INDEX "readiness_snapshot_taken_at_idx" ON "readiness_snapshot" USING btree ("taken_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "readiness_snapshot_row_cohort_idx" ON "readiness_snapshot_row" USING btree ("snapshot_id","campus_id","batch_id");--> statement-breakpoint
CREATE INDEX "readiness_snapshot_row_category_idx" ON "readiness_snapshot_row" USING btree ("snapshot_id","category");
--> statement-breakpoint
REVOKE UPDATE, DELETE ON readiness_snapshot_row FROM campus_app;
--> statement-breakpoint
CREATE FUNCTION protect_readiness_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_user = 'campus_app' THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'Snapshots cannot be deleted' USING ERRCODE = 'check_violation';
    END IF;
    IF (OLD.id, OLD.label, OLD.taken_by, OLD.config_version_id, OLD.note, OLD.created_at)
       IS DISTINCT FROM
       (NEW.id, NEW.label, NEW.taken_by, NEW.config_version_id, NEW.note, NEW.created_at)
       OR OLD.hidden_at IS NOT NULL AND NEW.hidden_at IS DISTINCT FROM OLD.hidden_at
       OR OLD.hidden_by IS NOT NULL AND NEW.hidden_by IS DISTINCT FROM OLD.hidden_by
       OR OLD.status = 'complete' AND NEW.status <> 'complete'
       OR OLD.status = 'failed' AND NEW.status <> 'failed'
       OR OLD.status = 'running' AND NEW.status NOT IN ('running', 'complete', 'failed')
       OR OLD.taken_at IS NOT NULL AND NEW.taken_at IS DISTINCT FROM OLD.taken_at
       OR NEW.status = 'complete' AND NEW.taken_at IS NULL
       OR NEW.hidden_at IS NOT NULL AND (NEW.hidden_by IS NULL OR NEW.status <> 'complete')
    THEN
      RAISE EXCEPTION 'Snapshot metadata is immutable' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER protect_readiness_snapshot_before_change BEFORE UPDATE OR DELETE ON readiness_snapshot
FOR EACH ROW EXECUTE FUNCTION protect_readiness_snapshot();
