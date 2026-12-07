CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
ALTER TABLE "student_profile" ADD COLUMN "profile_slug" text;--> statement-breakpoint
ALTER TABLE "student_profile" ADD COLUMN "profile_slug_regenerated_at" timestamp with time zone;--> statement-breakpoint

CREATE FUNCTION student_profile_base_slug(full_name text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  tokens text[];
  first_tok text;
  last_tok text;
BEGIN
  SELECT array_agg(m[1])
  INTO tokens
  FROM regexp_matches(lower(coalesce(full_name, '')), '[a-z0-9]+', 'g') AS m;

  IF tokens IS NULL OR array_length(tokens, 1) IS NULL THEN
    RETURN 'student';
  END IF;

  WHILE array_length(tokens, 1) > 1 AND tokens[array_length(tokens, 1)] ~ '^[0-9]+$' LOOP
    tokens := tokens[1 : array_length(tokens, 1) - 1];
  END LOOP;

  first_tok := left(tokens[1], 30);
  IF array_length(tokens, 1) > 1 THEN
    last_tok := left(tokens[array_length(tokens, 1)], 30);
    RETURN first_tok || '-' || last_tok;
  END IF;
  RETURN first_tok;
END
$$;--> statement-breakpoint

CREATE FUNCTION student_profile_generate_slug(full_name text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  alphabet CONSTANT text := '0123456789abcdefghijklmnopqrstuvwxyz';
  base_slug text := student_profile_base_slug(full_name);
  raw_bytes bytea;
  suffix text;
  candidate text;
  i integer;
BEGIN
  LOOP
    raw_bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    suffix := '';
    FOR i IN 0..3 LOOP
      suffix := suffix || substr(alphabet, 1 + (get_byte(raw_bytes, i) % 36), 1);
    END LOOP;
    candidate := base_slug || '-' || suffix;
    IF NOT EXISTS (SELECT 1 FROM student_profile WHERE profile_slug = candidate) THEN
      RETURN candidate;
    END IF;
  END LOOP;
END
$$;--> statement-breakpoint

CREATE FUNCTION student_profile_assign_slug() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_full_name text;
BEGIN
  IF NEW.profile_slug IS NULL OR btrim(NEW.profile_slug) = '' THEN
    SELECT full_name INTO v_full_name FROM student WHERE id = NEW.student_id;
    NEW.profile_slug := student_profile_generate_slug(v_full_name);
  ELSE
    NEW.profile_slug := lower(btrim(NEW.profile_slug));
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint

CREATE FUNCTION student_skills_text(skills text[]) RETURNS text
LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT coalesce(array_to_string(skills, ' '), '');
$$;--> statement-breakpoint

UPDATE "student_profile" sp
SET "profile_slug" = student_profile_generate_slug(s."full_name")
FROM "student" s
WHERE s."id" = sp."student_id"
  AND (sp."profile_slug" IS NULL OR btrim(sp."profile_slug") = '');--> statement-breakpoint

ALTER TABLE "student_profile" ALTER COLUMN "profile_slug" SET DEFAULT '';--> statement-breakpoint
ALTER TABLE "student_profile" ALTER COLUMN "profile_slug" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "student_profile" ADD CONSTRAINT "student_profile_profile_slug_key" UNIQUE("profile_slug");--> statement-breakpoint
ALTER TABLE "student_profile" ADD CONSTRAINT "student_profile_profile_slug_check" CHECK ("student_profile"."profile_slug" ~ '^[a-z0-9]+(?:-[a-z0-9]+)*-[a-z0-9]{4}$' AND char_length("student_profile"."profile_slug") BETWEEN 6 AND 100);--> statement-breakpoint

CREATE TRIGGER student_profile_assign_slug
  BEFORE INSERT ON "student_profile"
  FOR EACH ROW EXECUTE FUNCTION student_profile_assign_slug();--> statement-breakpoint

CREATE INDEX "student_full_name_trgm_idx" ON "student" USING gin ("full_name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "student_profile_skills_gin_idx" ON "student_profile" USING gin ("skills");--> statement-breakpoint
CREATE INDEX "student_profile_skills_trgm_idx" ON "student_profile" USING gin (student_skills_text("skills") gin_trgm_ops);
