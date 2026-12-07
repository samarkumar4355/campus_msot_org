CREATE TABLE "academic_profile" (
	"student_id" uuid PRIMARY KEY NOT NULL,
	"tenth_pct" numeric(5, 2),
	"twelfth_pct" numeric(5, 2),
	"cgpa" numeric(4, 2),
	"active_backlogs" smallint DEFAULT 0 NOT NULL,
	"attendance_pct" numeric(5, 2),
	"as_of" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "academic_tenth_range" CHECK ("academic_profile"."tenth_pct" BETWEEN 0 AND 100),
	CONSTRAINT "academic_twelfth_range" CHECK ("academic_profile"."twelfth_pct" BETWEEN 0 AND 100),
	CONSTRAINT "academic_cgpa_range" CHECK ("academic_profile"."cgpa" BETWEEN 0 AND 10),
	CONSTRAINT "academic_attendance_range" CHECK ("academic_profile"."attendance_pct" BETWEEN 0 AND 100),
	CONSTRAINT "academic_backlogs_range" CHECK ("academic_profile"."active_backlogs" >= 0)
);
--> statement-breakpoint
CREATE TABLE "internal_assessment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"student_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"semester_no" smallint NOT NULL,
	"kind" text NOT NULL,
	"sequence" smallint NOT NULL,
	"subject" text,
	"score" numeric(10, 2) NOT NULL,
	"max_score" numeric(10, 2) NOT NULL,
	"held_on" date NOT NULL,
	"updated_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "internal_assessment_identity_key" UNIQUE NULLS NOT DISTINCT("student_id","session_id","semester_no","kind","sequence","subject"),
	CONSTRAINT "internal_semester_range" CHECK ("internal_assessment"."semester_no" BETWEEN 1 AND 12),
	CONSTRAINT "internal_kind_check" CHECK ("internal_assessment"."kind" IN ('MST', 'UT')),
	CONSTRAINT "internal_sequence_range" CHECK ("internal_assessment"."sequence" BETWEEN 1 AND 32767),
	CONSTRAINT "internal_subject_check" CHECK ("internal_assessment"."subject" IS NULL OR (length(trim("internal_assessment"."subject")) BETWEEN 1 AND 120 AND "internal_assessment"."subject" = trim("internal_assessment"."subject"))),
	CONSTRAINT "internal_score_range" CHECK ("internal_assessment"."score" >= 0 AND "internal_assessment"."score" <= "internal_assessment"."max_score" AND "internal_assessment"."max_score" > 0)
);
--> statement-breakpoint
CREATE TABLE "semester_result" (
	"id" uuid PRIMARY KEY NOT NULL,
	"student_id" uuid NOT NULL,
	"semester_no" smallint NOT NULL,
	"session_id" uuid NOT NULL,
	"sgpa" numeric(4, 2) NOT NULL,
	"published_on" date,
	"updated_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "semester_student_number_key" UNIQUE("student_id","semester_no"),
	CONSTRAINT "semester_number_range" CHECK ("semester_result"."semester_no" BETWEEN 1 AND 12),
	CONSTRAINT "semester_sgpa_range" CHECK ("semester_result"."sgpa" BETWEEN 0 AND 10)
);
--> statement-breakpoint
ALTER TABLE "academic_profile" ADD CONSTRAINT "academic_profile_student_id_student_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "academic_profile" ADD CONSTRAINT "academic_profile_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "internal_assessment" ADD CONSTRAINT "internal_assessment_student_id_student_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "internal_assessment" ADD CONSTRAINT "internal_assessment_session_id_academic_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."academic_session"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "internal_assessment" ADD CONSTRAINT "internal_assessment_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "semester_result" ADD CONSTRAINT "semester_result_student_id_student_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "semester_result" ADD CONSTRAINT "semester_result_session_id_academic_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."academic_session"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "semester_result" ADD CONSTRAINT "semester_result_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE TRIGGER academic_profile_updated_at BEFORE UPDATE ON academic_profile FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER semester_result_updated_at BEFORE UPDATE ON semester_result FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER internal_assessment_updated_at BEFORE UPDATE ON internal_assessment FOR EACH ROW EXECUTE FUNCTION set_updated_at();
