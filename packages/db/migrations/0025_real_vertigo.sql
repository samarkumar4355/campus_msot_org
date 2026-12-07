CREATE TABLE "assessment_score" (
	"id" uuid PRIMARY KEY NOT NULL,
	"student_id" uuid NOT NULL,
	"assessment_type_id" uuid NOT NULL,
	"assessed_on" date NOT NULL,
	"score" numeric(10, 2) NOT NULL,
	"max_score_at_entry" numeric(10, 2) NOT NULL,
	"evaluator_user_id" uuid NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"test_attempt_id" uuid,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assessment_score_day_key" UNIQUE("student_id","assessment_type_id","assessed_on"),
	CONSTRAINT "assessment_score_range" CHECK ("assessment_score"."max_score_at_entry" > 0 AND "assessment_score"."score" >= 0 AND "assessment_score"."score" <= "assessment_score"."max_score_at_entry"),
	CONSTRAINT "assessment_score_source" CHECK ("assessment_score"."source" IN ('manual', 'online_test'))
);
--> statement-breakpoint
CREATE TABLE "assessment_type" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"max_score" numeric(10, 2) NOT NULL,
	"score_area" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assessment_type_code_unique" UNIQUE("code"),
	CONSTRAINT "assessment_type_max_positive" CHECK ("assessment_type"."max_score" > 0)
);
--> statement-breakpoint
ALTER TABLE "assessment_score" ADD CONSTRAINT "assessment_score_student_id_student_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_score" ADD CONSTRAINT "assessment_score_assessment_type_id_assessment_type_id_fk" FOREIGN KEY ("assessment_type_id") REFERENCES "public"."assessment_type"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_score" ADD CONSTRAINT "assessment_score_evaluator_user_id_user_id_fk" FOREIGN KEY ("evaluator_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assessment_score_latest_idx" ON "assessment_score" USING btree ("student_id","assessment_type_id","assessed_on" DESC NULLS LAST,"updated_at" DESC NULLS LAST);
--> statement-breakpoint
CREATE TRIGGER assessment_type_updated_at BEFORE UPDATE ON assessment_type FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER assessment_score_updated_at BEFORE UPDATE ON assessment_score FOR EACH ROW EXECUTE FUNCTION set_updated_at();
