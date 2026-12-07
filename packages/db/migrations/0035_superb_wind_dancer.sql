CREATE TABLE "club" (
	"id" uuid PRIMARY KEY NOT NULL,
	"campus_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"description" text NOT NULL,
	"logo_url" text,
	"lead_student_id" uuid,
	"mentors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_campus_slug_key" UNIQUE("campus_id","slug"),
	CONSTRAINT "club_slug_format_check" CHECK ("club"."slug" ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND char_length("club"."slug") BETWEEN 2 AND 100),
	CONSTRAINT "club_name_check" CHECK (char_length(trim("club"."name")) BETWEEN 1 AND 120),
	CONSTRAINT "club_description_check" CHECK (char_length(trim("club"."description")) >= 1),
	CONSTRAINT "club_category_check" CHECK ("club"."category" IN ('technical','entrepreneurship','sports','cultural','community','other')),
	CONSTRAINT "club_logo_https_check" CHECK ("club"."logo_url" IS NULL OR "club"."logo_url" ~ '^https://[^[:space:]]+$'),
	CONSTRAINT "club_mentors_array_check" CHECK (jsonb_typeof("club"."mentors") = 'array')
);
--> statement-breakpoint
CREATE TABLE "club_membership" (
	"club_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_membership_club_id_student_id_pk" PRIMARY KEY("club_id","student_id"),
	CONSTRAINT "club_membership_role_check" CHECK ("club_membership"."role" IN ('member', 'lead'))
);
--> statement-breakpoint
CREATE TABLE "landing_card" (
	"id" uuid PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"link" text NOT NULL,
	"image_url" text,
	"order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "landing_card_title_check" CHECK (char_length(trim("landing_card"."title")) BETWEEN 1 AND 120),
	CONSTRAINT "landing_card_description_check" CHECK (char_length(trim("landing_card"."description")) BETWEEN 1 AND 500),
	CONSTRAINT "landing_card_link_check" CHECK ("landing_card"."link" ~ '^/([^/]|$)' OR "landing_card"."link" ~ '^https://[^[:space:]]+$'),
	CONSTRAINT "landing_card_image_https_check" CHECK ("landing_card"."image_url" IS NULL OR "landing_card"."image_url" ~ '^https://[^[:space:]]+$'),
	CONSTRAINT "landing_card_order_check" CHECK ("landing_card"."order" >= 0)
);
--> statement-breakpoint
ALTER TABLE "club" ADD CONSTRAINT "club_campus_id_campus_id_fk" FOREIGN KEY ("campus_id") REFERENCES "public"."campus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club" ADD CONSTRAINT "club_lead_student_id_student_id_fk" FOREIGN KEY ("lead_student_id") REFERENCES "public"."student"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club" ADD CONSTRAINT "club_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club" ADD CONSTRAINT "club_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_membership" ADD CONSTRAINT "club_membership_club_id_club_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."club"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_membership" ADD CONSTRAINT "club_membership_student_id_student_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "landing_card" ADD CONSTRAINT "landing_card_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "landing_card" ADD CONSTRAINT "landing_card_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "club_lead_student_idx" ON "club" USING btree ("lead_student_id");--> statement-breakpoint
CREATE INDEX "club_membership_student_idx" ON "club_membership" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX "landing_card_active_order_idx" ON "landing_card" USING btree ("active","order");--> statement-breakpoint
ALTER TABLE "event" ADD CONSTRAINT "event_club_id_club_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."club"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON club, club_membership, landing_card TO campus_app;
