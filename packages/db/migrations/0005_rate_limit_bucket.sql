CREATE TABLE "rate_limit_bucket" (
	"key" text NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "rate_limit_bucket_pkey" PRIMARY KEY("key","window_start"),
	CONSTRAINT "rate_limit_bucket_count_check" CHECK ("rate_limit_bucket"."count" >= 1),
	CONSTRAINT "rate_limit_bucket_window_check" CHECK ("rate_limit_bucket"."expires_at" > "rate_limit_bucket"."window_start"),
	CONSTRAINT "rate_limit_bucket_key_length_check" CHECK (char_length("rate_limit_bucket"."key") BETWEEN 1 AND 256)
);
--> statement-breakpoint
CREATE INDEX "rate_limit_bucket_expires_at_idx" ON "rate_limit_bucket" USING btree ("expires_at");