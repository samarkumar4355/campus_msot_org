CREATE TABLE "blog_post" (
	"id" uuid PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"slug" text NOT NULL,
	"excerpt" text NOT NULL,
	"content" text NOT NULL,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"cover_image" text,
	"author_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blog_post_slug_key" UNIQUE("slug"),
	CONSTRAINT "blog_post_slug_format_check" CHECK ("blog_post"."slug" ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND char_length("blog_post"."slug") BETWEEN 2 AND 180),
	CONSTRAINT "blog_post_title_check" CHECK (char_length(trim("blog_post"."title")) BETWEEN 1 AND 200),
	CONSTRAINT "blog_post_excerpt_check" CHECK (char_length(trim("blog_post"."excerpt")) BETWEEN 1 AND 500),
	CONSTRAINT "blog_post_content_check" CHECK (char_length(trim("blog_post"."content")) >= 1),
	CONSTRAINT "blog_post_cover_image_url_check" CHECK ("blog_post"."cover_image" IS NULL OR "blog_post"."cover_image" ~ '^https?://[^[:space:]]+$')
);
--> statement-breakpoint
ALTER TABLE "blog_post" ADD CONSTRAINT "blog_post_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "blog_post_created_at_idx" ON "blog_post" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "blog_post_author_id_created_at_idx" ON "blog_post" USING btree ("author_id","created_at");