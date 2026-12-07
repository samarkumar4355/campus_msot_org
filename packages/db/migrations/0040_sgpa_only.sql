DROP TABLE "academic_profile" CASCADE;--> statement-breakpoint
DROP TABLE "internal_assessment" CASCADE;--> statement-breakpoint
DROP TABLE "assessment_score" CASCADE;--> statement-breakpoint
DROP TABLE "assessment_type" CASCADE;--> statement-breakpoint
ALTER TABLE "readiness_score_current" DROP COLUMN "cs_fundamentals";--> statement-breakpoint
ALTER TABLE "readiness_score_current" DROP COLUMN "communication_aptitude";--> statement-breakpoint
ALTER TABLE "readiness_snapshot_row" DROP COLUMN "cs_fundamentals";--> statement-breakpoint
ALTER TABLE "readiness_snapshot_row" DROP COLUMN "communication_aptitude";--> statement-breakpoint
-- SGPA is the only mark kept: rewrite every stored scoring config to the 5-area shape (academics =
-- mean SGPA; no assessment-driven areas; DSA without the mock-test share). Other settings are kept.
UPDATE "scoring_config_version"
SET "config" = ("config" - 'csFundamentals' - 'communicationAptitude' - 'assessmentMax')
  || jsonb_build_object(
    'weights', '{"academics":20,"dsa":30,"projectsGithub":25,"openSource":15,"hackathons":10}'::jsonb,
    'academics', '{"sgpaMax":10}'::jsonb,
    'dsa', (("config" -> 'dsa') - 'mockShare' - 'mockAssessment') || '{"problemShare":0.6,"ratingShare":0.4}'::jsonb
  ),
  "updated_at" = now();
--> statement-breakpoint
-- Force the next recompute to rewrite every current score under the SGPA-only model.
UPDATE "readiness_score_current" SET "input_hash" = 'pre-sgpa-only';
