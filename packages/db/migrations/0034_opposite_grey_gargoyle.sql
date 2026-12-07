CREATE TABLE "event" (
	"id" uuid PRIMARY KEY NOT NULL,
	"campus_id" uuid,
	"club_id" uuid,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"description_md" text NOT NULL,
	"poster_url" text,
	"registration_url" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"category" text NOT NULL,
	"visibility" text DEFAULT 'members' NOT NULL,
	"speaker_name" text,
	"speaker_consent" boolean DEFAULT false NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_slug_key" UNIQUE("slug"),
	CONSTRAINT "event_slug_format_check" CHECK ("event"."slug" ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND char_length("event"."slug") BETWEEN 2 AND 160),
	CONSTRAINT "event_title_check" CHECK (char_length(trim("event"."title")) BETWEEN 1 AND 200),
	CONSTRAINT "event_description_check" CHECK (char_length(trim("event"."description_md")) >= 1),
	CONSTRAINT "event_category_check" CHECK ("event"."category" IN ('webinar','workshop','contest','programme','seminar','meetup','other')),
	CONSTRAINT "event_visibility_check" CHECK ("event"."visibility" IN ('members','public')),
	CONSTRAINT "event_dates_check" CHECK ("event"."ends_at" >= "event"."starts_at"),
	CONSTRAINT "event_registration_https_check" CHECK ("event"."registration_url" ~ '^https://[^[:space:]]+$'),
	CONSTRAINT "event_poster_https_check" CHECK ("event"."poster_url" IS NULL OR "event"."poster_url" ~ '^https://[^[:space:]]+$'),
	CONSTRAINT "event_speaker_name_check" CHECK ("event"."speaker_name" IS NULL OR char_length(trim("event"."speaker_name")) BETWEEN 1 AND 160)
);
--> statement-breakpoint
ALTER TABLE "event" ADD CONSTRAINT "event_campus_id_campus_id_fk" FOREIGN KEY ("campus_id") REFERENCES "public"."campus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event" ADD CONSTRAINT "event_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event" ADD CONSTRAINT "event_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "event_campus_starts_idx" ON "event" USING btree ("campus_id","starts_at");--> statement-breakpoint
CREATE INDEX "event_visibility_starts_idx" ON "event" USING btree ("visibility","starts_at");--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON event TO campus_app;
