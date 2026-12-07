ALTER TABLE "opportunity" ADD COLUMN IF NOT EXISTS "organiser_type" text;
ALTER TABLE "opportunity" ADD COLUMN IF NOT EXISTS "edition_year" integer;

CREATE UNIQUE INDEX IF NOT EXISTS "opportunity_hackathon_edition_dedupe_idx"
  ON "opportunity" (lower(trim("title")), lower(trim("organiser")), "edition_year")
  WHERE "category" = 'hackathon' AND "edition_year" IS NOT NULL AND "publish_status" <> 'archived';
