-- 0011 handle_conflict (Phase 10, Prompt 10.2): admin-visible flag for refused handle claims
-- (plan.md §11.2). Expand-only. Rollback: DROP TABLE handle_conflict; (nothing references it).
CREATE TABLE "handle_conflict" (
	"id" uuid PRIMARY KEY NOT NULL,
	"claimant_student_id" uuid NOT NULL,
	"claimant_campus_id" uuid NOT NULL,
	"holder_student_id" uuid NOT NULL,
	"holder_campus_id" uuid NOT NULL,
	"platform" "external_platform" NOT NULL,
	"handle_normalized" "citext" NOT NULL,
	"attempted_handle" text NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolved_by" uuid,
	"resolution_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "handle_conflict_distinct_students_check" CHECK ("handle_conflict"."claimant_student_id" <> "handle_conflict"."holder_student_id"),
	CONSTRAINT "handle_conflict_resolution_check" CHECK (("handle_conflict"."resolved_at" IS NULL) = ("handle_conflict"."resolved_by" IS NULL) AND char_length(coalesce("handle_conflict"."resolution_note", '')) <= 500)
);
--> statement-breakpoint
ALTER TABLE "handle_conflict" ADD CONSTRAINT "handle_conflict_claimant_student_id_student_id_fk" FOREIGN KEY ("claimant_student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "handle_conflict" ADD CONSTRAINT "handle_conflict_claimant_campus_id_campus_id_fk" FOREIGN KEY ("claimant_campus_id") REFERENCES "public"."campus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "handle_conflict" ADD CONSTRAINT "handle_conflict_holder_student_id_student_id_fk" FOREIGN KEY ("holder_student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "handle_conflict" ADD CONSTRAINT "handle_conflict_holder_campus_id_campus_id_fk" FOREIGN KEY ("holder_campus_id") REFERENCES "public"."campus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "handle_conflict" ADD CONSTRAINT "handle_conflict_resolved_by_user_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "handle_conflict_open_claim_idx" ON "handle_conflict" USING btree ("claimant_student_id","platform","handle_normalized") WHERE "handle_conflict"."resolved_at" IS NULL;--> statement-breakpoint
CREATE INDEX "handle_conflict_claimant_campus_idx" ON "handle_conflict" USING btree ("claimant_campus_id","resolved_at");--> statement-breakpoint
CREATE INDEX "handle_conflict_holder_campus_idx" ON "handle_conflict" USING btree ("holder_campus_id","resolved_at");--> statement-breakpoint
CREATE INDEX "handle_conflict_holder_student_idx" ON "handle_conflict" USING btree ("holder_student_id");--> statement-breakpoint
CREATE TRIGGER handle_conflict_set_updated_at BEFORE UPDATE ON handle_conflict
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
