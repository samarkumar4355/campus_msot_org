CREATE TABLE "scoring_config_version" (
	"id" uuid PRIMARY KEY NOT NULL,
	"version" integer NOT NULL,
	"status" text NOT NULL,
	"config" jsonb NOT NULL,
	"note" text,
	"created_by" uuid,
	"activated_by" uuid,
	"activated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "scoring_config_status_check" CHECK ("status" IN ('draft', 'active', 'retired')),
	CONSTRAINT "scoring_config_version_positive" CHECK ("version" > 0),
	CONSTRAINT "scoring_config_json_object" CHECK (jsonb_typeof("config") = 'object')
);
--> statement-breakpoint
ALTER TABLE "scoring_config_version" ADD CONSTRAINT "scoring_config_version_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scoring_config_version" ADD CONSTRAINT "scoring_config_version_activated_by_user_id_fk" FOREIGN KEY ("activated_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "scoring_config_version_version_key" ON "scoring_config_version" USING btree ("version");--> statement-breakpoint
CREATE UNIQUE INDEX "scoring_config_one_active_key" ON "scoring_config_version" USING btree ("status") WHERE "scoring_config_version"."status" = 'active';--> statement-breakpoint
CREATE INDEX "scoring_config_status_idx" ON "scoring_config_version" USING btree ("status");
--> statement-breakpoint
CREATE TRIGGER scoring_config_updated_at BEFORE UPDATE ON scoring_config_version FOR EACH ROW EXECUTE FUNCTION set_updated_at();
