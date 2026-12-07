CREATE TABLE "product_report" (
	"id" uuid PRIMARY KEY NOT NULL,
	"product_id" uuid NOT NULL,
	"review_id" uuid,
	"reporter_student_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"note" text,
	"resolved_at" timestamp with time zone,
	"resolved_by" uuid,
	"resolution" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_report_reason_check" CHECK ("product_report"."reason" IN ('spam','offensive','fake','other')),
	CONSTRAINT "product_report_note_check" CHECK ("product_report"."note" IS NULL OR char_length("product_report"."note") <= 500),
	CONSTRAINT "product_report_resolution_check" CHECK (("product_report"."resolved_at" IS NULL) = ("product_report"."resolution" IS NULL) AND ("product_report"."resolution" IS NULL OR "product_report"."resolution" IN ('hidden','dismissed')))
);
--> statement-breakpoint
CREATE TABLE "product_review" (
	"id" uuid PRIMARY KEY NOT NULL,
	"product_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"rating" smallint NOT NULL,
	"body" text NOT NULL,
	"reply" text,
	"replied_at" timestamp with time zone,
	"hidden_at" timestamp with time zone,
	"hidden_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_review_student_key" UNIQUE("product_id","student_id"),
	CONSTRAINT "product_review_rating_check" CHECK ("product_review"."rating" BETWEEN 1 AND 5),
	CONSTRAINT "product_review_body_check" CHECK (char_length(trim("product_review"."body")) BETWEEN 1 AND 2000),
	CONSTRAINT "product_review_reply_check" CHECK ("product_review"."reply" IS NULL OR char_length(trim("product_review"."reply")) BETWEEN 1 AND 2000)
);
--> statement-breakpoint
CREATE TABLE "product_vote" (
	"id" uuid PRIMARY KEY NOT NULL,
	"product_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"value" smallint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_vote_student_key" UNIQUE("product_id","student_id"),
	CONSTRAINT "product_vote_value_check" CHECK ("product_vote"."value" IN (-1, 1))
);
--> statement-breakpoint
ALTER TABLE "product_report" ADD CONSTRAINT "product_report_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_report" ADD CONSTRAINT "product_report_review_id_product_review_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."product_review"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_report" ADD CONSTRAINT "product_report_reporter_student_id_student_id_fk" FOREIGN KEY ("reporter_student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_report" ADD CONSTRAINT "product_report_resolved_by_user_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_review" ADD CONSTRAINT "product_review_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_review" ADD CONSTRAINT "product_review_student_id_student_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_review" ADD CONSTRAINT "product_review_hidden_by_user_id_fk" FOREIGN KEY ("hidden_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_vote" ADD CONSTRAINT "product_vote_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_vote" ADD CONSTRAINT "product_vote_student_id_student_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_report_open_idx" ON "product_report" USING btree ("product_id") WHERE "product_report"."resolved_at" IS NULL;--> statement-breakpoint
CREATE INDEX "product_review_product_idx" ON "product_review" USING btree ("product_id","created_at");--> statement-breakpoint
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON product_vote, product_review, product_report TO campus_app;--> statement-breakpoint
CREATE TRIGGER product_vote_set_updated_at BEFORE UPDATE ON product_vote FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER product_review_set_updated_at BEFORE UPDATE ON product_review FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER product_report_set_updated_at BEFORE UPDATE ON product_report FOR EACH ROW EXECUTE FUNCTION set_updated_at();
